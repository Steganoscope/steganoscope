import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { encode, decode, decodeLevels, decodeLevelsSteps, dropsOf, fromPcm16, minutesAround, pauseBefore, replay, toPcm16, MAX_SECONDS, REPLAY_SHIFT, TRIAL_TUNES, ULTRA_LEVEL, type Hush } from '../src/lib/chirp.ts';

// A stand-in for the keyed stream the native core makes from the app key: the same bytes for the same (key, minute,
// nonce), unrelated bytes otherwise.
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
const NONCE = new Uint8Array([0x12, 0xab]);
// What a greeting carries: eight bytes, the fingerprint of the phone's key (lib/fingerprint.ts).
const key = (seed: number) => Uint8Array.from({ length: 8 }, (_, i) => (seed * 31 + i * 7 + (i === 0 ? 2 : 0)) & 255);

let state = 987654321;
const rnd = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

type Air = { snr?: number; ppm?: number; echoMs?: number; echoGain?: number; lead?: number; tail?: number; gain?: number; hum?: number };
// What a microphone might hear: the sound, a little late, quieter, with an echo, white noise at `snr` dB under it, and
// a loud low hum on top.
function air(sound: Float32Array, rate: number, o: Air = {}): Float32Array {
  const lead = Math.round(rate * (o.lead ?? 0.3)), tail = Math.round(rate * (o.tail ?? 0.5));
  const x = new Float32Array(lead + sound.length + tail), stretch = 1 + (o.ppm ?? 0) * 1e-6, d = Math.round(rate * (o.echoMs ?? 0) / 1000);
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
  if (o.hum) for (let i = 0; i < x.length; i++) x[i] += o.hum * (Math.sin(2 * Math.PI * 120 * i / rate) + 0.7 * Math.sin(2 * Math.PI * 1000 * i / rate) + 0.5 * Math.sin(2 * Math.PI * 3100 * i / rate));
  return x;
}

const same = (a: Uint8Array | undefined, b: Uint8Array) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);
const heard = (pcm: Float32Array, rate: number, minutes = [MINUTE - 1, MINUTE, MINUTE + 1], hushes: Hush[] = [HUSH]) => decode(pcm, rate, minutes, hushes);

test('a greeting is the fingerprint, read back from what the air carries, in about two seconds', () => {
  const k = key(1);
  const sound = encode(k, MINUTE, NONCE, HUSH, 48000);
  const seconds = sound.length / 48000;
  assert.ok(seconds > 1.8 && seconds < 2.2, `${seconds} s`);
  const got = heard(air(sound, 48000), 48000);
  assert.equal(got.length, 1);
  assert.ok(same(got[0], k));
});

test('a greeting is held to a quarter of the full scale (12 dB under it) and stays up in the band above 17 kHz', () => {
  const sound = encode(key(2), MINUTE, NONCE, HUSH, 48000);
  let peak = 0; for (const s of sound) peak = Math.max(peak, Math.abs(s));
  assert.ok(peak <= 0.26 && peak > 0.2, `peak ${peak}`); // the level of what the speaker is asked for in the band above 17 kHz
  // energy below 15 kHz, measured with a few probe tones, is a small fraction of the energy at 18 kHz
  const power = (f: number) => {
    let re = 0, im = 0; const w = 2 * Math.PI * f / 48000;
    for (let i = 0; i < sound.length; i++) { re += sound[i] * Math.cos(w * i); im += sound[i] * Math.sin(w * i); }
    return (re * re + im * im) / sound.length;
  };
  const low = Math.max(power(1000), power(5000), power(10000), power(15000)), high = Math.max(power(17800), power(18300), power(18800));
  assert.ok(low < high / 1000, `low ${low}, high ${high}`);
});

test('the symbols begin and end softly, so that no click is heard when the tone changes', () => {
  const sound = encode(key(3), MINUTE, NONCE, HUSH, 48000);
  const symbol = Math.round(48000 * 0.08), start = Math.round(48000 * 0.06); // the chirp, then 80 ms each
  const edge = Math.round(48000 * 0.0005);
  for (let k = 0; k < 20; k++) {
    let a = 0, b = 0;
    for (let i = 0; i < edge; i++) { a = Math.max(a, Math.abs(sound[start + k * symbol + i])); b = Math.max(b, Math.abs(sound[start + (k + 1) * symbol - 1 - i])); }
    assert.ok(a < 0.2 && b < 0.2, `symbol ${k}: ${a} ${b}`);
  }
});

test('works at the rates phones record at', () => {
  for (const rate of [44100, 48000]) {
    const k = key(4);
    const got = heard(air(encode(k, MINUTE, NONCE, HUSH, rate), rate), rate);
    assert.equal(got.length, 1, `${rate}`);
    assert.ok(same(got[0], k), `${rate}`);
  }
});

test('survives noise, an echo, a clock that is a little off and a loud hum', () => {
  let right = 0, trials = 12;
  for (let t = 0; t < trials; t++) {
    const k = key(10 + t), rate = t % 2 ? 44100 : 48000;
    const sound = encode(k, MINUTE, Uint8Array.of(t, 255 - t), HUSH, rate);
    const heardIt = heard(air(sound, rate, { snr: 0, ppm: 80, echoMs: 4 + rnd() * 20, echoGain: 0.4, lead: 0.1 + rnd() * 0.5, gain: 0.1, hum: 0.15 }), rate);
    if (heardIt.length === 1 && same(heardIt[0], k)) right++;
  }
  assert.ok(right >= 11, `${right} of ${trials}`);
});

test('the minute before and after still reads; two minutes away does not', () => {
  const k = key(5), sound = encode(k, MINUTE, NONCE, HUSH, 48000), x = air(sound, 48000);
  for (const slip of [-1, 0, 1]) assert.equal(heard(x, 48000, [MINUTE + slip - 1, MINUTE + slip, MINUTE + slip + 1]).length, 1, `${slip}`);
  for (const slip of [-3, 3, 10]) assert.equal(heard(x, 48000, [MINUTE + slip - 1, MINUTE + slip, MINUTE + slip + 1]).length, 0, `${slip}`);
});

test('another build of the app, with another key, hears nothing', () => {
  const x = air(encode(key(6), MINUTE, NONCE, HUSH, 48000), 48000);
  assert.deepEqual(heard(x, 48000, undefined, [OTHER]), []);
  assert.equal(heard(x, 48000, undefined, [OTHER, HUSH]).length, 1, 'the second key of a build that holds two');
});

test('every greeting is on the air as different tones, even from the same phone in the same minute', () => {
  const k = key(7), a = encode(k, MINUTE, Uint8Array.of(1, 2), HUSH, 48000), b = encode(k, MINUTE, Uint8Array.of(3, 4), HUSH, 48000);
  const symbol = Math.round(48000 * 0.08), start = Math.round(48000 * 0.06) + 4 * symbol; // after the plain nonce
  const toneAt = (x: Float32Array, n: number) => {
    let best = -1, at = 0;
    for (let v = 0; v < 16; v++) {
      const w = 2 * Math.PI * (17600 + v * 100) / 48000; let re = 0, im = 0;
      for (let i = symbol >> 2; i < symbol - (symbol >> 2); i++) { re += x[start + n * symbol + i] * Math.cos(w * i); im += x[start + n * symbol + i] * Math.sin(w * i); }
      const p = re * re + im * im; if (p > best) { best = p; at = v; }
    }
    return at;
  };
  let alike = 0; const hist = new Array(16).fill(0);
  for (let n = 0; n < 20; n++) { const ta = toneAt(a, n), tb = toneAt(b, n); if (ta === tb) alike++; hist[ta]++; }
  assert.ok(alike <= 6, `${alike} of 20 symbols the same`); // by chance 1.25
  assert.ok(Math.max(...hist) <= 6, `one tone used ${Math.max(...hist)} times of 20: ${hist}`);
});

test('a burst that damages the greeting gives nothing, not another key', () => {
  const sound = encode(key(8), MINUTE, NONCE, HUSH, 48000);
  const x = air(sound, 48000);
  const at = Math.round(48000 * 1); // inside the 2-second greeting
  for (let i = 0; i < 48000 * 0.5; i++) x[at + i] = Math.sin(2 * Math.PI * 17800 * i / 48000) * 0.8; // a steady tone over six symbols
  assert.deepEqual(heard(x, 48000), []);
});

test('two greetings in one recording are both read', () => {
  const ka = key(20), kb = key(21), a = encode(ka, MINUTE, Uint8Array.of(9, 9), HUSH, 48000), b = encode(kb, MINUTE, Uint8Array.of(8, 8), HUSH, 48000);
  const x = new Float32Array(Math.round(48000 * 2) + a.length + b.length + 48000);
  x.set(a, 24000); x.set(b, 24000 + a.length + 48000);
  const got = heard(x, 48000);
  assert.equal(got.length, 2);
  assert.ok(same(got[0], ka) && same(got[1], kb));
});

test('silence, room noise and music are not greetings', () => {
  assert.deepEqual(heard(new Float32Array(48000 * 8), 48000), []);
  const noise = new Float32Array(48000 * 8); for (let i = 0; i < noise.length; i++) noise[i] = gauss() * 0.2;
  assert.deepEqual(heard(noise, 48000), []);
  const music = new Float32Array(48000 * 8); for (let i = 0; i < music.length; i++) music[i] = 0.3 * (Math.sin(2 * Math.PI * 440 * i / 48000) + Math.sin(2 * Math.PI * 660 * i / 48000));
  assert.deepEqual(heard(music, 48000), []);
});

test('a steady tone in the band, such as a pest repeller, is not a greeting and does not make it work forever', () => {
  const x = new Float32Array(48000 * 30);
  for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * 18400 * i / 48000);
  const t = Date.now();
  assert.deepEqual(heard(x, 48000), []);
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});

test('a greeting lost in loud broadband bursts is still not read as another key', () => {
  const x = new Float32Array(48000 * 10);
  for (let i = 0; i < x.length; i++) x[i] = (Math.floor(i / 4800) % 2 ? 1 : 0) * gauss() * 0.5;
  assert.deepEqual(heard(x, 48000), []);
});

test('a recording longer than the bound is read from its end, and a rate that cannot carry the band is refused', () => {
  const k = key(30), sound = encode(k, MINUTE, NONCE, HUSH, 48000);
  const x = new Float32Array(48000 * (MAX_SECONDS + 20) + sound.length);
  x.set(sound, x.length - sound.length - 24000);
  const got = heard(x, 48000);
  assert.equal(got.length, 1);
  assert.ok(same(got[0], k));
  assert.deepEqual(heard(new Float32Array(16000 * 8), 16000), []);
  assert.throws(() => encode(k, MINUTE, NONCE, HUSH, 16000), /rate/);
  assert.deepEqual(heard(x, 0), []);
  assert.deepEqual(heard(x, Number.NaN), []);
});

test('a refused rate is named in the reason, so that a log shows what the speaker runs at', () => {
  assert.throws(() => encode(key(1), MINUTE, NONCE, HUSH, 24000), /24000 Hz/);
  assert.throws(() => encode(key(1), MINUTE, NONCE, HUSH, 0), /0 Hz/);
});

test('only a fingerprint of eight bytes can be sent', () => {
  for (const bad of [0, 1, 7, 9, 33]) assert.throws(() => encode(new Uint8Array(bad), MINUTE, NONCE, HUSH, 48000), /8 bytes/, `${bad}`);
  assert.throws(() => encode(key(1), MINUTE, new Uint8Array(3), HUSH, 48000), /nonce/);
});

test('samples cross to the phone and back as 16-bit little-endian, and are clipped, not wrapped', () => {
  const x = Float32Array.of(0, 0.5, -0.5, 1, -1, 2, -3, 0.25);
  const bytes = toPcm16(x);
  assert.equal(bytes.length, 16);
  const back = fromPcm16(bytes);
  assert.equal(back.length, 8);
  for (let i = 0; i < 5; i++) assert.ok(Math.abs(back[i] - x[i]) < 1e-4, `${i}`);
  assert.ok(back[5] > 0.999 && back[6] < -0.999);
  assert.deepEqual([...toPcm16(Float32Array.of(0.5))], [0x00, 0x40]);
  assert.equal(fromPcm16(new Uint8Array(5)).length, 2, 'a half sample at the end is dropped');
  assert.equal(fromPcm16(new Uint8Array(0)).length, 0);
  const sound = encode(key(40), MINUTE, NONCE, HUSH, 48000);
  const got = heard(air(fromPcm16(toPcm16(sound)), 48000), 48000);
  assert.equal(got.length, 1, 'the greeting survives being turned into 16 bits');
});

test('the clock of a sender may be a minute off either way', () => {
  assert.deepEqual(minutesAround(29_000_123 * 60_000 + 5), [29_000_122, 29_000_123, 29_000_124]);
  assert.deepEqual(minutesAround(0), [-1, 0, 1]);
});

test('a phone greets again after a while that is never the same twice, so that two phones do not keep talking over each other', () => {
  const seen = new Set<number>();
  for (const r of [0, 0.25, 0.5, 0.999999]) { const s = pauseBefore(r); seen.add(s); assert.ok(s >= 9000 && s < 18_000, `${s}`); }
  assert.equal(seen.size, 4);
  assert.equal(pauseBefore(-5), 9000);
  assert.ok(pauseBefore(7) < 18_000);
  assert.ok(pauseBefore(Number.NaN) >= 9000);
  assert.ok(9000 > 2500 + 500, 'a greeting is over before the next may begin');
});

// What a microphone hears at a fixed room noise (not scaled with the greeting), the greeting at `gain`. The noise is given as it was when
// the greeting peaked at 0.8; the greeting is now held to ULTRA_LEVEL, so it is scaled to keep the signal against the noise that these
// tests were written for. A real room that was as loud as that is 10 dB worse for the greeting than it was.
const inRoom = (sound: Float32Array, rate: number, gain: number, sigma: number) => {
  const x = air(sound, rate, { gain });
  for (let i = 0; i < x.length; i++) x[i] += gauss() * sigma * (ULTRA_LEVEL / 0.8);
  return x;
};

test('how loud a greeting came in is told with its fingerprint: louder in the same room reads higher', () => {
  const k = key(5), sound = encode(k, MINUTE, NONCE, HUSH, 48000);
  const level = (gain: number) => {
    const got = decodeLevels(inRoom(sound, 48000, gain, 0.1), 48000, [MINUTE], [HUSH]);
    assert.equal(got.length, 1, `gain ${gain}`);
    assert.ok(same(got[0].id, k));
    return got[0].level;
  };
  const close = level(1), middle = level(0.4), far = level(0.2);
  assert.ok(close > middle && middle > far, `${close} ${middle} ${far}`);
  assert.ok(close - far > 8, `${close - far} dB between loud and quiet`);
});

test('the level does not depend on the recording being loud overall, only on the greeting against its room', () => {
  const sound = encode(key(6), MINUTE, NONCE, HUSH, 48000);
  const a = decodeLevels(inRoom(sound, 48000, 1, 0.1), 48000, [MINUTE], [HUSH])[0].level;
  const b = decodeLevels(inRoom(sound, 48000, 0.5, 0.05), 48000, [MINUTE], [HUSH])[0].level;
  const c = decodeLevels(inRoom(sound, 48000, 0.001, 0.0001), 48000, [MINUTE], [HUSH])[0].level;
  assert.ok(Math.abs(a - b) < 4, `${a} and ${b}`);
  assert.ok(Math.abs(a - c) < 4, `${a} and, a thousand times quieter all round, ${c}`);
});

test('a level is a number of decibels from 0 to 60, whatever the recording, and decode gives the same fingerprints without it', () => {
  const k = key(7), sound = encode(k, MINUTE, NONCE, HUSH, 44100);
  for (const gain of [1, 0.05]) {
    const levels = decodeLevels(air(sound, 44100, { gain }), 44100, [MINUTE], [HUSH]);
    for (const l of levels) assert.ok(Number.isFinite(l.level) && l.level >= 0 && l.level <= 60, `${l.level}`);
  }
  const plain = decode(air(sound, 44100), 44100, [MINUTE], [HUSH]), withLevel = decodeLevels(air(sound, 44100), 44100, [MINUTE], [HUSH]);
  assert.equal(plain.length, withLevel.length);
  assert.ok(same(plain[0], withLevel[0].id));
  assert.deepEqual(decodeLevels(new Float32Array(1000), 48000, [MINUTE], [HUSH]), []);
});

test('what was heard says which minute and nonce it was sent with, so that the same sound can be made again', () => {
  const k = key(8), sound = encode(k, MINUTE, NONCE, HUSH, 48000);
  const got = decodeLevels(air(sound, 48000), 48000, [MINUTE - 1, MINUTE, MINUTE + 1], [HUSH]);
  assert.equal(got.length, 1);
  assert.equal(got[0].minute, MINUTE);
  assert.ok(same(got[0].nonce, NONCE));
  assert.ok(got[0].id.length === 8);
});

// The tone a symbol of a greeting is sent on, read from the samples: the strongest of sixteen tones `step` apart from `first`.
const toneOf = (x: Float32Array, rate: number, first: number, symbol: number, n: number) => {
  const len = Math.round(rate * 0.08), start = Math.round(rate * 0.06) + n * len;
  let best = -1, at = 0;
  for (let v = 0; v < 16; v++) {
    const w = 2 * Math.PI * (first + v * 100) / rate; let re = 0, im = 0;
    for (let i = len >> 2; i < len - (len >> 2); i++) { re += x[start + i] * Math.cos(w * i); im += x[start + i] * Math.sin(w * i); }
    const p = re * re + im * im; if (p > best) { best = p; at = v; }
  }
  return at;
};

test('the replay is the very same greeting, sixteen kilohertz lower, in the range of hearing', () => {
  const k = key(21), real = encode(k, MINUTE, NONCE, HUSH, 48000), low = replay(k, MINUTE, NONCE, HUSH, 48000, 1);
  assert.equal(REPLAY_SHIFT, 16000);
  assert.equal(low.length, real.length);
  for (let n = 0; n < 24; n++) {
    // after the sweep: the four plain nonce tones, then the shuffled ones; the same tone number at either height
    assert.equal(toneOf(low, 48000, 17600 - REPLAY_SHIFT, 0, n), toneOf(real, 48000, 17600, 0, n), `symbol ${n}`);
  }
  // nothing up in the band that phones read greetings in: the replay cannot be taken for a greeting
  assert.deepEqual(heard(air(low, 48000), 48000), []);
});

test('the replay sits between 1.5 and 3.7 kHz: its energy is there and not above 5 kHz', () => {
  const low = replay(key(22), MINUTE, NONCE, HUSH, 48000, 1);
  const band = (a: number, b: number) => {
    let e = 0;
    for (let f = a; f < b; f += 50) { let re = 0, im = 0; const w = 2 * Math.PI * f / 48000; for (let i = 0; i < low.length; i++) { re += low[i] * Math.cos(w * i); im += low[i] * Math.sin(w * i); } e += re * re + im * im; }
    return e;
  };
  assert.ok(band(1500, 3700) > 50 * band(5000, 22000), 'almost all of it is in the low range');
});

test('the replay is quieter by the gain given, and never passes it', () => {
  const k = key(23);
  const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const full = peak(replay(k, MINUTE, NONCE, HUSH, 48000, 1)), half = peak(replay(k, MINUTE, NONCE, HUSH, 48000, 0.5)), small = peak(replay(k, MINUTE, NONCE, HUSH, 48000, 0.12));
  assert.ok(full <= 1 && full > 0.5, `${full}`);
  assert.ok(Math.abs(half - full / 2) < 0.02, `${half} against ${full}`);
  assert.ok(small < 0.13 && small > 0.05, `${small}`);
  assert.ok(peak(replay(k, MINUTE, NONCE, HUSH, 48000, 5)) <= 1, 'a gain over 1 is held to the full scale');
  assert.equal(peak(replay(k, MINUTE, NONCE, HUSH, 48000, 0)), 0);
  assert.equal(peak(replay(k, MINUTE, NONCE, HUSH, 48000, Number.NaN)), 0);
});

test('what a phone heard is enough to make its replay: the same sound from the id, minute and nonce it was heard with', () => {
  const k = key(24), real = encode(k, MINUTE, NONCE, HUSH, 48000);
  const got = decodeLevels(air(real, 48000), 48000, [MINUTE - 1, MINUTE, MINUTE + 1], [OTHER, HUSH])[0];
  assert.equal(got.hush, 1, 'which of the keyed streams read it');
  const again = replay(got.id, got.minute, got.nonce, [OTHER, HUSH][got.hush], 48000, 0.5);
  assert.deepEqual(again, replay(k, MINUTE, NONCE, HUSH, 48000, 0.5));
});

test('a greeting can be sent with its band lowered by some Hz and at a level of its own, and is read only where the reader listens', () => {
  const k = key(4), tune = { drop: 2000, level: 0.8 };
  const sound = encode(k, MINUTE, NONCE, HUSH, 48000, tune);
  let peak = 0; for (const v of sound) peak = Math.max(peak, Math.abs(v));
  assert.ok(peak <= 0.8 && peak > 0.7, `peak ${peak}`);
  const power = (f: number) => {
    let re = 0, im = 0; const w = 2 * Math.PI * f / 48000;
    for (let i = 0; i < sound.length; i++) { re += sound[i] * Math.cos(w * i); im += sound[i] * Math.sin(w * i); }
    return (re * re + im * im) / sound.length;
  };
  assert.ok(power(16300) > 100 * power(18300), 'the energy has moved down by the drop');
  const on = decodeLevels(air(sound, 48000), 48000, [MINUTE], [HUSH], [0, 2000, 3500]);
  assert.equal(on.length, 1);
  assert.ok(same(on[0].id, k));
  assert.equal(on[0].drop, 2000, 'the reader says which band it read it in');
  assert.equal(decodeLevels(air(sound, 48000), 48000, [MINUTE], [HUSH]).length, 0, 'a reader of the plain band does not read it');
});

test('without a tune a greeting is as it always was, and a greeting read in the plain band says its drop is 0', () => {
  const k = key(5);
  assert.deepEqual(encode(k, MINUTE, NONCE, HUSH, 48000), encode(k, MINUTE, NONCE, HUSH, 48000, { drop: 0, level: ULTRA_LEVEL }));
  const got = decodeLevels(air(encode(k, MINUTE, NONCE, HUSH, 48000), 48000), 48000, [MINUTE], [HUSH]);
  assert.equal(got[0].drop, 0);
});

test('greetings of different tunes in one recording are all read, each with its own drop', () => {
  const tunes = TRIAL_TUNES, gap = new Float32Array(48000);
  const parts: Float32Array[] = [];
  tunes.forEach((t, i) => parts.push(encode(key(10 + i), MINUTE, Uint8Array.of(i, 9), HUSH, 48000, t), gap));
  const all = new Float32Array(parts.reduce((n, a) => n + a.length, 0));
  let at = 0; for (const a of parts) { all.set(a, at); at += a.length; }
  const got = decodeLevels(air(all, 48000), 48000, [MINUTE], [HUSH], dropsOf(tunes));
  assert.equal(got.length, tunes.length);
  tunes.forEach((t, i) => assert.equal(got.find(g => same(g.id, key(10 + i)))?.drop, t.drop));
});

test('the trial sends each band at a quiet and a loud level, and a reader listens in each band once', () => {
  assert.deepEqual(dropsOf(TRIAL_TUNES), [0, 2000, 3500]);
  assert.equal(TRIAL_TUNES.length, 6);
  for (const d of [0, 2000, 3500]) assert.deepEqual(TRIAL_TUNES.filter(t => t.drop === d).map(t => t.level), [ULTRA_LEVEL, 0.8]);
});

// A phone's screen is drawn by the same thread that reads the recording, so the reading must hand the thread back often, and give
// the same answer as when it is read in one go.
test('reading a long recording in steps gives what reading it in one go gives, and hands back the thread many times on the way', () => {
  const ka = key(40), kb = key(41), a = encode(ka, MINUTE, Uint8Array.of(1, 2), HUSH, 48000), b = encode(kb, MINUTE, Uint8Array.of(3, 4), HUSH, 48000);
  const x = new Float32Array(48000 * 16);
  x.set(a, 48000 * 2); x.set(b, 48000 * 9);
  const minutes = [MINUTE - 1, MINUTE, MINUTE + 1], drops = dropsOf(TRIAL_TUNES);
  const whole = decodeLevels(x, 48000, minutes, [HUSH], drops);
  assert.equal(whole.length >= 2, true);
  const steps = decodeLevelsSteps(x, 48000, minutes, [HUSH], drops);
  let handed = 0, r = steps.next();
  while (!r.done) { handed++; r = steps.next(); }
  assert.ok(handed >= 300, `${handed} times in 16 s of recording read in three bands`);
  assert.deepEqual(r.value, whole);
});

test('even a recording of silence is read in steps, a few seconds of it in tens of them', () => {
  const steps = decodeLevelsSteps(new Float32Array(48000 * 3), 48000, [MINUTE], [HUSH]);
  let handed = 0;
  while (!steps.next().done) handed++;
  assert.ok(handed >= 40, `${handed}`);
});
