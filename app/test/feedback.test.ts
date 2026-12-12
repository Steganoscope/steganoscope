import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { encode, decode, toPcm16, fromPcm16, type Hush } from '../src/lib/chirp.ts';
import { WORD, sendFrame as sendOn, hearFrames as hearOn, replayFrame as replayOn, type Frame } from '../src/lib/feedback.ts';
import { hearFrames, referenceAir, replayFrame, sendFrame } from './helpers/air.ts';

// A stand-in for the keyed stream the native core makes from the app key.
const hushOf = (appKey: string): Hush => (minute, nonce, n) => {
  const out = new Uint8Array(n);
  for (let at = 0, counter = 0; at < n; counter++) {
    const m = createHmac('sha256', appKey).update(`${minute}:${counter}:`).update(nonce).digest();
    for (let i = 0; i < m.length && at < n; i++) out[at++] = m[i];
  }
  return out;
};
const HUSH = hushOf('official build key'), OTHER = hushOf('another build key');
const MINUTE = 29_000_123;
const MINUTES = [MINUTE - 1, MINUTE, MINUTE + 1];

let state = 24681357;
const rnd = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

type Air = { snr?: number; ppm?: number; echoMs?: number; echoGain?: number; lead?: number; tail?: number; gain?: number; hum?: number };
function air(sound: Float32Array, rate: number, o: Air = {}): Float32Array {
  const lead = Math.round(rate * (o.lead ?? 0.3)), tail = Math.round(rate * (o.tail ?? 0.5));
  const x = new Float32Array(lead + sound.length + tail), stretch = 1 + (o.ppm ?? 0) * 1e-6, d = Math.round((rate * (o.echoMs ?? 0)) / 1000);
  const gain = o.gain ?? 1;
  for (let i = 0; i < sound.length; i++) {
    const j = lead + Math.round(i * stretch);
    x[j] += sound[i] * gain;
    if (d && j + d < x.length) x[j + d] += sound[i] * gain * (o.echoGain ?? 0.4);
  }
  if (o.snr !== undefined) {
    let p = 0; for (const s of sound) p += s * s; p = (p / sound.length) * gain * gain;
    const sigma = Math.sqrt(p / 10 ** (o.snr / 10));
    for (let i = 0; i < x.length; i++) x[i] += gauss() * sigma;
  }
  if (o.hum) for (let i = 0; i < x.length; i++) x[i] += o.hum * (Math.sin((2 * Math.PI * 120 * i) / rate) + 0.7 * Math.sin((2 * Math.PI * 1000 * i) / rate) + 0.5 * Math.sin((2 * Math.PI * 3100 * i) / rate));
  return x;
}

const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (seed * 37 + i * 11 + 5) & 255);
const bind = (seed = 1): Frame => ({ kind: 'bind', transfer: bytes(4, seed), alias: bytes(2, seed + 1), handle: 0xa3c1 ^ seed, fresh: 200 - seed, started: 77 + seed });
const word = (w: number, handle = 0xa3): Frame => ({ kind: 'word', handle, word: w });
const missed = (start = 412, length = 12, handle = 0xa3): Frame => ({ kind: 'missed', handle, start, length });
const nonceFor = (f: Frame, k: number) => (f.kind === 'bind' ? Uint8Array.of(k & 255, (k * 7 + 1) & 255) : Uint8Array.of(k & 255));
const hear = (pcm: Float32Array, rate = 48000, minutes = MINUTES, hushes: Hush[] = [HUSH]) => hearFrames(pcm, rate, minutes, hushes);
const sameFrame = (a: Frame, b: Frame) => JSON.stringify(a, (_, v) => (v instanceof Uint8Array ? Array.from(v) : v)) === JSON.stringify(b, (_, v) => (v instanceof Uint8Array ? Array.from(v) : v));

test('each of the three frames is read back as it was sent', () => {
  for (const f of [bind(), word(WORD.SLOWER), word(WORD.ALL_RECEIVED, 0), missed(), missed(65535, 255, 255)]) {
    const got = hear(air(sendFrame(f, MINUTE, nonceFor(f, 9), HUSH, 48000), 48000));
    assert.equal(got.length, 1, f.kind);
    assert.ok(sameFrame(got[0].frame, f), `${f.kind}: ${JSON.stringify(got[0].frame)}`);
  }
});

test('how long each is on the air: a bind about 2.3 s, a word about 0.9 s, a missed about 1.2 s', () => {
  const seconds = (f: Frame) => sendFrame(f, MINUTE, nonceFor(f, 1), HUSH, 48000).length / 48000;
  assert.ok(Math.abs(seconds(bind()) - 2.3) < 0.1, `${seconds(bind())}`);
  assert.ok(Math.abs(seconds(word(1)) - 0.86) < 0.1, `${seconds(word(1))}`);
  assert.ok(Math.abs(seconds(missed()) - 1.18) < 0.1, `${seconds(missed())}`);
});

test('it stays in the greeting\'s band, held to the greeting\'s level (a quarter of the full scale)', () => {
  for (const f of [bind(), word(1), missed()]) {
    const x = sendFrame(f, MINUTE, nonceFor(f, 3), HUSH, 48000);
    let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
    assert.ok(peak <= 0.26 && peak > 0.2, `${peak}`);
    // energy below 15 kHz, measured with a few probe tones, is a small fraction of the energy at 18 kHz (as for a greeting)
    const power = (f: number) => {
      let re = 0, im = 0; const w = (2 * Math.PI * f) / 48000;
      for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(w * i); im += x[i] * Math.sin(w * i); }
      return (re * re + im * im) / x.length;
    };
    const low = Math.max(power(1000), power(5000), power(10000), power(15000)), high = Math.max(power(17800), power(18300), power(18800));
    assert.ok(low < high / 1000, `${f.kind}: low ${low}, high ${high}`);
  }
});

test('words and missed survive noise, an echo, a clock that is a little off and a loud hum', () => {
  for (const make of [(t: number) => word(1 + (t % 5), t), (t: number) => missed(100 + t * 31, 1 + t, t)]) {
    let right = 0; const trials = 12;
    for (let t = 0; t < trials; t++) {
      const f = make(t), rate = t % 2 ? 44100 : 48000;
      const got = hear(air(sendFrame(f, MINUTE, nonceFor(f, t), HUSH, rate), rate, { snr: 0, ppm: 80, echoMs: 4 + rnd() * 20, echoGain: 0.4, lead: 0.1 + rnd() * 0.5, gain: 0.1, hum: 0.15 }), rate);
      if (got.length === 1 && sameFrame(got[0].frame, f)) right++;
    }
    assert.ok(right >= 10, `${right} of ${trials}`);
  }
});

test('a bind survives a quieter room, and works at both rates', () => {
  for (const rate of [44100, 48000]) {
    const f = bind(rate % 7), got = hear(air(sendFrame(f, MINUTE, nonceFor(f, 5), HUSH, rate), rate, { snr: 6, ppm: 60, echoMs: 8, gain: 0.2 }), rate);
    assert.equal(got.length, 1, `${rate}`);
    assert.ok(sameFrame(got[0].frame, f), `${rate}`);
  }
});

test('a greeting is not read as feedback, and feedback is not read as a greeting', () => {
  const greeting = encode(bytes(8, 4), MINUTE, Uint8Array.of(1, 2), HUSH, 48000);
  assert.deepEqual(hear(air(greeting, 48000)), []);
  for (const f of [bind(), word(2), missed()]) assert.deepEqual(decode(air(sendFrame(f, MINUTE, nonceFor(f, 2), HUSH, 48000), 48000), 48000, MINUTES, [HUSH]), [], f.kind);
});

test('a greeting and feedback in one recording are each read by their own reader', () => {
  const g = encode(bytes(8, 6), MINUTE, Uint8Array.of(7, 7), HUSH, 48000), f = word(WORD.LESS_DENSE), w = sendFrame(f, MINUTE, nonceFor(f, 4), HUSH, 48000);
  const x = new Float32Array(48000 * 2 + g.length + w.length + 48000);
  x.set(g, 24000); x.set(w, 24000 + g.length + 48000);
  assert.equal(decode(x, 48000, MINUTES, [HUSH]).length, 1);
  const got = hear(x);
  assert.equal(got.length, 1);
  assert.ok(sameFrame(got[0].frame, f));
});

test('another build of the app, with another key, hears nothing', () => {
  const f = word(1), x = air(sendFrame(f, MINUTE, nonceFor(f, 1), HUSH, 48000), 48000);
  assert.deepEqual(hear(x, 48000, MINUTES, [OTHER]), []);
  assert.equal(hear(x, 48000, MINUTES, [OTHER, HUSH]).length, 1);
});

test('the minute before and after still reads; two minutes away does not', () => {
  const f = missed(), x = air(sendFrame(f, MINUTE, nonceFor(f, 1), HUSH, 48000), 48000);
  for (const slip of [-1, 0, 1]) assert.equal(hear(x, 48000, [MINUTE + slip - 1, MINUTE + slip, MINUTE + slip + 1]).length, 1, `${slip}`);
  for (const slip of [-3, 3, 10]) assert.equal(hear(x, 48000, [MINUTE + slip - 1, MINUTE + slip, MINUTE + slip + 1]).length, 0, `${slip}`);
});

test('a burst that damages a frame gives nothing, not another frame', () => {
  for (const f of [word(1), missed(), bind()]) {
    const x = air(sendFrame(f, MINUTE, nonceFor(f, 2), HUSH, 48000), 48000), at = Math.round(48000 * 0.55);
    for (let i = 0; i < 48000 * 0.3; i++) x[at + i] = Math.sin((2 * Math.PI * 17800 * i) / 48000) * 0.8;
    assert.deepEqual(hear(x), [], f.kind);
  }
});

test('words and missed in one recording are all read, in the order heard, and a repeat of the same sound is read once', () => {
  const a = word(WORD.SLOWER), b = missed(900, 4), c = word(WORD.ALL_RECEIVED);
  const sa = sendFrame(a, MINUTE, nonceFor(a, 1), HUSH, 48000), sb = sendFrame(b, MINUTE, nonceFor(b, 2), HUSH, 48000), sc = sendFrame(c, MINUTE, nonceFor(c, 3), HUSH, 48000);
  const x = new Float32Array(24000 + sa.length + sb.length + sc.length + 3 * 48000);
  let at = 24000; for (const s of [sa, sb, sc]) { x.set(s, at); at += s.length + 48000; }
  const got = hear(x);
  assert.equal(got.length, 3);
  assert.ok(sameFrame(got[0].frame, a) && sameFrame(got[1].frame, b) && sameFrame(got[2].frame, c));
  assert.equal(hear(air(sa, 48000)).length, 1);
});

test('two words with the same content are on the air as different tones', () => {
  const f = word(1), a = sendFrame(f, MINUTE, Uint8Array.of(1), HUSH, 48000), b = sendFrame(f, MINUTE, Uint8Array.of(2), HUSH, 48000);
  const n = Math.min(a.length, b.length), step = Math.round(48000 * 0.08);
  let alike = 0, parts = 0;
  for (let at = Math.round(48000 * 0.06) + 2 * step; at + step <= n; at += step, parts++) {
    let d = 0, s = 0; for (let i = 0; i < step; i++) { d += (a[at + i] - b[at + i]) ** 2; s += a[at + i] ** 2; }
    if (d < s * 0.2) alike++;
  }
  assert.ok(alike <= parts / 3, `${alike} of ${parts} symbols the same`);
});

test('what was heard says the minute, the nonce and the key it came with, and how loud it came in', () => {
  const f = word(WORD.FASTER), n = Uint8Array.of(0x5c), got = hear(air(sendFrame(f, MINUTE, n, HUSH, 48000), 48000, { gain: 0.5 }), 48000, MINUTES, [OTHER, HUSH]);
  assert.equal(got.length, 1);
  assert.equal(got[0].minute, MINUTE);
  assert.deepEqual(Array.from(got[0].nonce), [0x5c]);
  assert.equal(got[0].hush, 1);
  assert.ok(got[0].level >= 0 && got[0].level <= 60, `${got[0].level}`);
});

test('the sender plays a frame it heard back lower and audible: the same frame, 16 kHz down, never louder than the gain', () => {
  const f = missed(), n = nonceFor(f, 6), rate = 48000;
  const low = replayFrame(f, MINUTE, n, HUSH, rate, 0.5);
  let peak = 0; for (const v of low) peak = Math.max(peak, Math.abs(v));
  assert.ok(peak <= 0.5 * 0.81 && peak > 0.2, `${peak}`);
  assert.equal(low.length, sendFrame(f, MINUTE, n, HUSH, rate).length);
  // its energy is in the range of hearing, 1.6 to 3.1 kHz, and not up in the band the phones read
  let up = 0, all = 0; const diff = new Float32Array(low.length); for (let i = 1; i < low.length; i++) diff[i] = low[i] - low[i - 1];
  for (let i = 0; i < low.length; i++) { all += low[i] * low[i]; up += diff[i] * diff[i]; }
  assert.ok(up < all * 0.5, 'not in the high band'); // a difference of a 3 kHz tone at 48 kHz is about 0.4 of it in energy
  assert.deepEqual(hear(air(low, rate)), [], 'the phones do not take it for a frame');
  assert.deepEqual(replayFrame(f, MINUTE, n, HUSH, rate, 0).every(v => v === 0), true);
  assert.deepEqual(replayFrame(f, MINUTE, n, HUSH, rate, Number.NaN).every(v => v === 0), true);
});

test('a frame that cannot be sent is refused, rather than sent wrong', () => {
  const ok = (f: Frame, k = 1) => () => sendFrame(f, MINUTE, nonceFor(f, k), HUSH, 48000);
  assert.throws(ok({ ...(bind() as any), transfer: bytes(3, 1) }), /transfer/);
  assert.throws(ok({ ...(bind() as any), alias: bytes(3, 1) }), /alias/);
  assert.throws(ok({ ...(bind() as any), handle: 65536 }), /handle/);
  assert.throws(ok({ ...(bind() as any), fresh: 256 }), /fresh/);
  assert.throws(ok({ ...(bind() as any), started: -1 }), /started/);
  assert.throws(ok(word(1, 256)), /handle/);
  assert.throws(ok(word(16)), /word/);
  assert.throws(ok(word(1.5)), /word/);
  assert.throws(ok(missed(65536, 1)), /start/);
  assert.throws(ok(missed(5, 0)), /length/);
  assert.throws(ok(missed(5, 256)), /length/);
  assert.throws(() => sendFrame(word(1), MINUTE, Uint8Array.of(1, 2), HUSH, 48000), /nonce/);
  assert.throws(() => sendFrame(bind(), MINUTE, Uint8Array.of(1), HUSH, 48000), /nonce/);
  assert.throws(() => sendFrame(word(1), MINUTE, Uint8Array.of(1), HUSH, 8000), /rate/);
});

test('a frame as the phone gives it, 16-bit samples, is read the same', () => {
  const f = word(WORD.MORE_DENSE), got = hear(fromPcm16(toPcm16(air(sendFrame(f, MINUTE, nonceFor(f, 1), HUSH, 48000), 48000))));
  assert.equal(got.length, 1);
  assert.ok(sameFrame(got[0].frame, f));
});

test('silence, room noise and music are not feedback, and a steady tone in the band does not keep the reader busy', () => {
  assert.deepEqual(hear(new Float32Array(48000 * 8)), []);
  const noise = new Float32Array(48000 * 8); for (let i = 0; i < noise.length; i++) noise[i] = gauss() * 0.2;
  assert.deepEqual(hear(noise), []);
  const tone = new Float32Array(48000 * 30); for (let i = 0; i < tone.length; i++) tone[i] = 0.5 * Math.sin((2 * Math.PI * 18400 * i) / 48000);
  const t = Date.now();
  assert.deepEqual(hear(tone), []);
  assert.ok(Date.now() - t < 8000, `${Date.now() - t} ms`);
});

test('the words are numbered as the protocol says, and a word of all zeros is "still here"', () => {
  assert.deepEqual([WORD.STILL_HERE, WORD.SLOWER, WORD.LESS_DENSE, WORD.FASTER, WORD.MORE_DENSE, WORD.ALL_RECEIVED], [0, 1, 2, 3, 4, 5]);
});

// What the app has: the same frames made and read through an `Air` (the native core, or here the reference behind it), as 16-bit samples.
test('through an air, a frame is made, read back and replayed lower as the reference does', () => {
  const on = referenceAir([HUSH]);
  for (const f of [bind(), word(WORD.SLOWER), missed()]) {
    const nonce = nonceFor(f, 3), sound = sendOn(on, f, MINUTE, nonce, 48000) as Uint8Array;
    assert.deepEqual(sound, toPcm16(sendFrame(f, MINUTE, nonce, HUSH, 48000)), f.kind);
    const got = hearOn(on, toPcm16(air(fromPcm16(sound), 48000)), 48000, MINUTES) as ReturnType<typeof hearFrames>;
    assert.equal(got.length, 1, f.kind);
    assert.ok(sameFrame(got[0].frame, f), f.kind);
    assert.deepEqual(got[0].nonce, nonce);
    const low = replayOn(on, f, MINUTE, nonce, 0, 48000, 0.5) as Uint8Array;
    assert.equal(low.length, sound.length);
    assert.deepEqual(hearOn(on, toPcm16(air(fromPcm16(low), 48000)), 48000, MINUTES), [], 'the replay is not a frame');
  }
});

test('through an air, what is not a frame is not one, and a greeting is not taken for one', () => {
  const on = referenceAir([HUSH]);
  assert.deepEqual(hearOn(on, new Uint8Array(48000 * 2 * 4), 48000, MINUTES), []);
  assert.deepEqual(hearOn(on, toPcm16(air(encode(bytes(8, 4), MINUTE, Uint8Array.of(1, 2), HUSH, 48000), 48000)), 48000, MINUTES), []);
});
