// The greeting's modem as the app sees it: what a frame on the air is (a shape), what is made of it and read from it, and the `Air` that does so.
// The sound is made and read in native code (native/core/chirp.cpp), off the thread that draws the screen, so every answer may come later; the
// JS reference of the same arithmetic (app/test/helpers/chirp.ts) is what the tests check it against. No React Native imports.

export const ID_BYTES = 8; // the fingerprint of a phone's key, which is what a greeting carries
export const NONCE_BYTES = 2;
export const REPLAY_SHIFT = 16000; // Hz: what a heard greeting is lowered by to be played back where it can be heard
export const MAX_SECONDS = 40; // of recording looked at, counted back from its end
export const MIN_RATE = 40000, MAX_RATE = 192000; // the band reaches 20 kHz, so the rate must be well over 40 kHz

// ULTRA_LEVEL is the peak of what the speaker is asked for in the band above 17 kHz: a quarter of the full scale, 12 dB under it. The value is
// a round number chosen as a starting point, not worked out from a limit or from reach: at 30 cm from a Mac's microphone it still read, and
// between two phones, or farther away, it has not been tried. It is a
// cap on what people and animals nearby are exposed to, and it costs reach, which is not measured on a device yet; the level at the
// speaker, in sound pressure, is not measured either (that needs a calibrated microphone good to 20 kHz). LEVEL is the peak of the
// replay, which is meant to be heard and follows the ringer volume.
export const ULTRA_LEVEL = 0.25;

// A greeting can be sent lower than the plain band, by `drop` Hz, and at a peak of its own `level` (0 to 1), to find out where phones hear
// one another: the plain band is {drop: 0, level: ULTRA_LEVEL}. A reader listens in each band it is given (`drops`), and says which it read.
export type Tune = { drop: number; level: number };
export const PLAIN: Tune = { drop: 0, level: ULTRA_LEVEL };
export const MAX_DROP = 8000;
// What a trial sends, in turn: each of three bands (the plain one, and two lower) at the plain level and at a loud one. The loud level is only for
// a trial: it is audible to some people and animals nearby.
export const TRIAL_TUNES: Tune[] = [0, 2000, 3500].flatMap(drop => [{ drop, level: ULTRA_LEVEL }, { drop, level: 0.8 }]);
export const dropsOf = (tunes: Tune[]): number[] => [...new Set(tunes.map(t => t.drop))].sort((a, b) => a - b);

// The bytes keyed by the app key, for a minute and a nonce: the same for the same three, unrelated otherwise.
export type Hush = (minute: number, nonce: Uint8Array, n: number) => Uint8Array;

// What a frame looks like on the air: the plain nonce, then `data` bytes and a two-byte check, masked and shuffled by the keyed stream. The
// label is mixed into that stream (and into the sweep's), so each kind of frame has a sweep and tones of its own: a reader of one kind does not
// read another's, and no byte is spent on saying which kind it is. The greeting's label is empty, which keeps it as it always was.
export type Shape = { label: Uint8Array; nonce: number; data: number };
export const GREETING: Shape = { label: new Uint8Array(0), nonce: NONCE_BYTES, data: ID_BYTES };

// How loud a greeting came in against its room, in decibels from 0 to 60.
export const MAX_LEVEL = 60;
// `minute` and `nonce` are what the greeting was sent with, so that the same sound can be made again (`encode`).
// `hush` is which of the keyed streams given read it (its place in `hushes`).
// `drop` is the band it was read in (0 is the plain one).
export type Heard = { id: Uint8Array; level: number; minute: number; nonce: Uint8Array; hush: number; drop: number };

// A frame of one of the `shapes` as it was heard: which shape (its place in the list given), its data, how loud (as above), and what it was
// sent with. Frames of different shapes can share a sweep, and then the check tells which it was.
export type Found = { shape: number; data: Uint8Array; level: number; minute: number; nonce: Uint8Array; hush: number; drop: number };

// Samples as the phone's side takes and gives them: 16-bit little-endian, mono.
export function toPcm16(x: Float32Array): Uint8Array {
  const out = new Uint8Array(x.length * 2), view = new DataView(out.buffer);
  for (let i = 0; i < x.length; i++) view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), true);
  return out;
}
export function fromPcm16(bytes: Uint8Array): Float32Array {
  const n = bytes.length >> 1, out = new Float32Array(n), view = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
  for (let i = 0; i < n; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}

// The minutes a sender's clock may be at, given ours (milliseconds since 1970): its own, and one either side.
export const minutesAround = (now: number) => { const m = Math.floor(now / 60000); return [m - 1, m, m + 1]; };

// How long to wait before greeting again, in milliseconds, from `r` between 0 and 1 (a random number): 9 to 18 s, so
// that two phones that began together do not go on greeting over each other.
export const pauseBefore = (r: number) => 9000 + Math.floor(9000 * Math.max(0, Math.min(0.999999, Number.isFinite(r) ? r : 0)));

// The modem: sound goes in and out as 16-bit little-endian mono samples (toPcm16), as the audio module takes and gives it. `keys` is how many app
// keys this build holds; `key` below is which of them (0 is the current one). Each answer is the value, or a promise of it.
export type Maybe<T> = T | Promise<T>;
export type Air = {
  keys: number;
  // The sound of a frame of `shape`, sent in `tune`'s band and level (the plain band when none is given).
  make(shape: Shape, data: Uint8Array, minute: number, nonce: Uint8Array, rate: number, tune?: Tune): Maybe<Uint8Array>;
  // The same frame lowered by REPLAY_SHIFT, at most `gain` (0 to 1) of the full scale, to be heard as it is replayed.
  replay(shape: Shape, data: Uint8Array, minute: number, nonce: Uint8Array, key: number, rate: number, gain: number): Maybe<Uint8Array>;
  // The frames of any of `shapes` in a recording, each once, in the order heard, as sent in one of `minutes`, in each of the bands `drops`.
  read(samples: Uint8Array, rate: number, minutes: number[], shapes: Shape[], drops: number[]): Maybe<Found[]>;
};

// Asks for something that may come now or later: `ok` gets it, in the same turn when it came as a value; a throw or a rejection goes to `bad`.
// `ok` must not throw.
export function when<T>(ask: () => Maybe<T>, ok: (v: T) => void, bad: (e: unknown) => void): void {
  let v: Maybe<T>;
  try {
    v = ask();
  } catch (e) {
    return bad(e);
  }
  if (v instanceof Promise) v.then(ok, bad);
  else ok(v);
}
