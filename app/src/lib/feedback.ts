// Feedback by sound: a phone that is reading a broadcast tells the phone that is sending it how it is going, in three kinds of short frame
// on the greeting's modem (lib/chirp.ts, shapes). A bind says who is reading and where it began; a word is a quick command ("slower"); a
// missed names a stretch of pieces that did not arrive. Each kind has its own label mixed into the keyed stream, so each has a sweep and
// tones of its own and none is taken for a greeting or for another kind. Nothing here signs a frame or keeps a secret: see docs/protocol.md.
// No React Native imports, so it is tested in Node (test/feedback.test.ts).
import type { Air, Found, Maybe, Shape } from './air.ts';

// The words, one byte each (the high four bits; the low four are spare and ignored). 6 to 15 are reserved: they are read, and acted on by nobody.
export const WORD = { STILL_HERE: 0, SLOWER: 1, LESS_DENSE: 2, FASTER: 3, MORE_DENSE: 4, ALL_RECEIVED: 5 } as const;

export type Bind = {
  kind: 'bind';
  transfer: Uint8Array; // 4 bytes: the start of the broadcast's identifier
  alias: Uint8Array; // 2 bytes: a nickname, the first two bytes of the reader's fingerprint (the one its greeting carries)
  handle: number; // 0 to 65535: made up by the reader for this broadcast
  fresh: number; // 0 to 255: the low bits of the number of a code the reader has just read
  started: number; // 0 to 255: where in the loop the reader began, as a share of it
};
export type Word = { kind: 'word'; handle: number; word: number }; // handle 0 to 255; word 0 to 15
export type Missed = { kind: 'missed'; handle: number; start: number; length: number }; // handle 0 to 255; start 0 to 65535; length 1 to 255
export type Frame = Bind | Word | Missed;

export const TRANSFER_BYTES = 4, ALIAS_BYTES = 2;
const label = (kind: string) => new TextEncoder().encode(`steganoscope feedback ${kind}`);
// The sizes: a bind is 10 bytes of data and a two-byte nonce; a word and a missed have a one-byte nonce. All have a two-byte check.
export const SHAPES: Shape[] = [
  { label: label('bind'), nonce: 2, data: 10 },
  { label: label('word'), nonce: 1, data: 2 },
  { label: label('missed'), nonce: 1, data: 4 },
];
const whole = (v: unknown, max: number, min = 0) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

export function pack(f: Frame): { shape: number; data: Uint8Array } {
  if (f.kind === 'bind') {
    if (f.transfer?.length !== TRANSFER_BYTES) throw new Error(`a bind names ${TRANSFER_BYTES} bytes of the transfer`);
    if (f.alias?.length !== ALIAS_BYTES) throw new Error(`a bind carries an alias of ${ALIAS_BYTES} bytes`);
    if (!whole(f.handle, 65535)) throw new Error('a bind handle is 0 to 65535');
    if (!whole(f.fresh, 255)) throw new Error('fresh is 0 to 255');
    if (!whole(f.started, 255)) throw new Error('started is 0 to 255');
    const d = new Uint8Array(10);
    d.set(f.transfer, 0); d.set(f.alias, 4);
    d[6] = f.handle >> 8; d[7] = f.handle & 255; d[8] = f.fresh; d[9] = f.started;
    return { shape: 0, data: d };
  }
  if (f.kind === 'word') {
    if (!whole(f.handle, 255)) throw new Error('a word handle is 0 to 255');
    if (!whole(f.word, 15)) throw new Error('a word is 0 to 15');
    return { shape: 1, data: Uint8Array.of(f.handle, f.word << 4) };
  }
  if (!whole(f.handle, 255)) throw new Error('a missed handle is 0 to 255');
  if (!whole(f.start, 65535)) throw new Error('a missed start is 0 to 65535');
  if (!whole(f.length, 255, 1)) throw new Error('a missed length is 1 to 255');
  return { shape: 2, data: Uint8Array.of(f.handle, f.start >> 8, f.start & 255, f.length) };
}

// The data of a frame as it is before its check, mask and shuffle (the vectors of spec/steganoscope.yaml give it).
export const frameData = (f: Frame): Uint8Array => pack(f).data;

// What was read back, as a frame; nothing for one that cannot be (a missed with no length).
export function unpack(shape: number, d: Uint8Array): Frame | null {
  if (shape === 0) return { kind: 'bind', transfer: d.slice(0, 4), alias: d.slice(4, 6), handle: (d[6] << 8) | d[7], fresh: d[8], started: d[9] };
  if (shape === 1) return { kind: 'word', handle: d[0], word: d[1] >> 4 };
  if (d[3] === 0) return null;
  return { kind: 'missed', handle: d[0], start: (d[1] << 8) | d[2], length: d[3] };
}

// The sound of a frame (16-bit samples), with a fresh nonce of the size its kind takes (two bytes for a bind, one for a word and a missed).
export function sendFrame(air: Air, f: Frame, minute: number, nonce: Uint8Array, rate: number): Maybe<Uint8Array> {
  const { shape, data } = pack(f);
  return air.make(SHAPES[shape], data, minute, nonce, rate);
}

// A frame as heard, played back where people can hear it, 16 kHz lower and at most `gain` of the full scale (see Air.replay). `key` is the app key
// that read it.
export function replayFrame(air: Air, f: Frame, minute: number, nonce: Uint8Array, key: number, rate: number, gain: number): Maybe<Uint8Array> {
  const { shape, data } = pack(f);
  return air.replay(SHAPES[shape], data, minute, nonce, key, rate, gain);
}

// A frame read from the air: how loud it came in (0 to 60, as for a greeting), and the minute, nonce and key it was sent with, so that the same
// sound can be made again.
export type HeardFrame = { frame: Frame; level: number; minute: number; nonce: Uint8Array; hush: number };

// The frames in `samples` (16-bit, mono, at `rate`), each once, in the order heard.
export function hearFrames(air: Air, samples: Uint8Array, rate: number, minutes: number[]): Maybe<HeardFrame[]> {
  const got = air.read(samples, rate, minutes, SHAPES, [0]);
  return got instanceof Promise ? got.then(unpackAll) : unpackAll(got);
}

function unpackAll(found: Found[]): HeardFrame[] {
  const out: HeardFrame[] = [];
  for (const h of found) {
    const frame = unpack(h.shape, h.data);
    if (frame) out.push({ frame, level: h.level, minute: h.minute, nonce: h.nonce, hush: h.hush });
  }
  return out;
}
