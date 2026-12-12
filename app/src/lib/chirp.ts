// The greeting as sound: a phone's fingerprint (eight bytes, lib/fingerprint.ts) sent as near-ultrasound (17.6 to 19.1 kHz) and read
// back from a recording.
// A short sweep marks the start, then one tone from sixteen for every four bits, 80 ms each, with soft edges. The
// signal is made and read here, as samples; the phone only plays and records them (modules/steganoscope-audio).
//
// A light scramble keeps the greeting from reading as an obvious pattern: the sweep's direction and pitch, the bits and
// the order of the tones all come from a stream keyed with the app's key (native/, `hush`), the minute and a two-byte
// nonce sent as it is. It is not secrecy: anything holding the app key reads it. A wrong key, or a minute that is more
// than one off, reads nothing, because the check at the end fails.
// No React Native imports, so it is tested in Node (test/chirp.test.ts).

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
const FIRST = 17600, STEP = 100, TONES = 16, SYMBOL = 0.08, CHIRP = 0.06, LEVEL = 0.8;

// A greeting can be sent lower than the plain band, by `drop` Hz, and at a peak of its own `level` (0 to 1), to find out where phones hear
// one another: the plain band is {drop: 0, level: ULTRA_LEVEL}. A reader listens in each band it is given (`drops`), and says which it read.
export type Tune = { drop: number; level: number };
export const PLAIN: Tune = { drop: 0, level: ULTRA_LEVEL };
const MAX_DROP = 8000;
// What a trial sends, in turn: each of three bands (the plain one, and two lower) at the plain level and at a loud one. The loud level is only for
// a trial: it is audible to some people and animals nearby.
export const TRIAL_TUNES: Tune[] = [0, 2000, 3500].flatMap(drop => [{ drop, level: ULTRA_LEVEL }, { drop, level: 0.8 }]);
export const dropsOf = (tunes: Tune[]): number[] => [...new Set(tunes.map(t => t.drop))].sort((a, b) => a - b);
const CHIRP_BASE = 17500, CHIRP_SPAN = 2100;

// What a frame looks like on the air: the plain nonce, then `data` bytes and a two-byte check, masked and shuffled by the keyed stream. The
// label is mixed into that stream (and into the sweep's), so each kind of frame has a sweep and tones of its own: a reader of one kind does not
// read another's, and no byte is spent on saying which kind it is. The greeting's label is empty, which keeps it as it always was.
export type Shape = { label: Uint8Array; nonce: number; data: number };
export const GREETING: Shape = { label: new Uint8Array(0), nonce: NONCE_BYTES, data: ID_BYTES };
const payloadOf = (sh: Shape) => sh.data + 2; // the data and its check
const symbolsOf = (sh: Shape) => sh.nonce * 2 + payloadOf(sh) * 2;
const streamOf = (sh: Shape) => payloadOf(sh) + payloadOf(sh) * 2 * (TONES - 1); // bytes of mask, then fifteen for each tone shuffle
const GATE_TONES = [17700, 18300, 18900, 19500];
const POWER_RATIO = 8, MIN_SCORE = 0.15, MAX_ATTEMPTS = 60;

// The bytes keyed by the app key, for a minute and a nonce: the same for the same three, unrelated otherwise.
export type Hush = (minute: number, nonce: Uint8Array, n: number) => Uint8Array;

const EMPTY = new Uint8Array(0);

function crc16(bytes: ArrayLike<number>, n: number) {
  let c = 0xffff;
  for (let k = 0; k < n; k++) {
    c ^= bytes[k] << 8;
    for (let i = 0; i < 8; i++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1;
    c &= 0xffff;
  }
  return c;
}

const check = (rate: number) => Number.isFinite(rate) && rate >= MIN_RATE && rate <= MAX_RATE;
const hann = (i: number, n: number) => 0.5 * (1 - Math.cos((2 * Math.PI * (i + 0.5)) / n));

// The sweep of a minute: which way it goes and where it starts.
type Sweep = { up: boolean; from: number };
function sweepOf(hush: Hush, minute: number, label: Uint8Array = EMPTY): Sweep {
  const h = hush(minute, label, 2);
  return { up: (h[0] & 1) === 1, from: CHIRP_BASE + (h[1] % 3) * 200 };
}
function chirpSamples(s: Sweep, rate: number, shift = 0, scale = 1, level = ULTRA_LEVEL): Float32Array {
  const n = Math.round(rate * CHIRP), T = n / rate, from = s.from - shift, a = s.up ? from : from + CHIRP_SPAN, b = s.up ? from + CHIRP_SPAN : from;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    out[i] = Math.sin(2 * Math.PI * (a * t + ((b - a) * t * t) / (2 * T))) * hann(i, n) * level * scale;
  }
  return out;
}

// The tone each symbol is sent on: shuffled, symbol by symbol, by the keyed stream.
function shuffle(stream: Uint8Array, symbol: number, sh: Shape): number[] {
  const p = Array.from({ length: TONES }, (_, i) => i), base = payloadOf(sh) + symbol * (TONES - 1);
  for (let i = TONES - 1, k = 0; i > 0; i--, k++) {
    const j = stream[base + k] % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}
function stream(hush: Hush, minute: number, nonce: Uint8Array, sh: Shape): Uint8Array {
  const key = sh.label.length ? Uint8Array.of(...sh.label, ...nonce) : nonce, n = streamOf(sh);
  const s = hush(minute, key, n);
  if (s.length < n) throw new Error('the keyed stream is too short');
  return s;
}

// The sound of a greeting: `id` (8 bytes, the fingerprint of the phone's public key), for the minute, with a fresh two-byte nonce.
export function encode(id: Uint8Array, minute: number, nonce: Uint8Array, hush: Hush, rate: number, tune: Tune = PLAIN): Float32Array {
  if (id.length !== ID_BYTES) throw new Error(`a greeting carries ${ID_BYTES} bytes`);
  return encodeShape(GREETING, id, minute, nonce, hush, rate, tune);
}

// A greeting as it was heard, played back where people can hear it: the very same sound (the same sweep and tones in the same order),
// lowered by REPLAY_SHIFT, so that the band of 17.6 to 19.1 kHz becomes 1.6 to 3.1 kHz, and at most `gain` (0 to 1) of the full scale. The
// phones' own readers do not take it for a greeting, as it is far below the band they listen in.
export function replay(id: Uint8Array, minute: number, nonce: Uint8Array, hush: Hush, rate: number, gain: number): Float32Array {
  if (id.length !== ID_BYTES) throw new Error(`a greeting carries ${ID_BYTES} bytes`);
  return replayShape(GREETING, id, minute, nonce, hush, rate, gain);
}

// The same for any shape of frame (lib/feedback.ts has its own): `data` is exactly `shape.data` bytes and `nonce` exactly `shape.nonce`.
export const encodeShape = (sh: Shape, data: Uint8Array, minute: number, nonce: Uint8Array, hush: Hush, rate: number, tune: Tune = PLAIN): Float32Array =>
  make(sh, data, minute, nonce, hush, rate, 0, 1, tune);
export const replayShape = (sh: Shape, data: Uint8Array, minute: number, nonce: Uint8Array, hush: Hush, rate: number, gain: number): Float32Array =>
  make(sh, data, minute, nonce, hush, rate, REPLAY_SHIFT, Number.isFinite(gain) ? Math.min(1, Math.max(0, gain)) : 0);

function make(sh: Shape, data: Uint8Array, minute: number, nonce: Uint8Array, hush: Hush, rate: number, shift: number, scale: number, tune: Tune = PLAIN): Float32Array {
  if (data.length !== sh.data) throw new Error(`a frame of this kind carries ${sh.data} bytes`);
  if (nonce.length !== sh.nonce) throw new Error(`a nonce is ${sh.nonce} bytes`);
  if (!check(rate)) throw new Error(`this sample rate (${rate} Hz) cannot carry the band`);
  if (!Number.isFinite(tune.drop) || tune.drop < 0 || tune.drop > MAX_DROP) throw new Error(`a band is lowered by 0 to ${MAX_DROP} Hz`);
  const lower = shift + tune.drop, level = (shift ? LEVEL : Math.min(1, Math.max(0, Number.isFinite(tune.level) ? tune.level : 0))) * scale;
  const s = stream(hush, minute, nonce, sh), P = payloadOf(sh), SYMBOLS = symbolsOf(sh), plain = sh.nonce * 2;
  const bytes = new Uint8Array(P), crc = crc16(data, sh.data);
  bytes.set(data);
  bytes[sh.data] = crc >> 8; bytes[sh.data + 1] = crc & 255;
  const nibbles: number[] = [];
  for (const b of nonce) nibbles.push(b >> 4, b & 15);
  for (let i = 0; i < P; i++) {
    const m = bytes[i] ^ s[i];
    nibbles.push(m >> 4, m & 15);
  }
  const sweep = chirpSamples(sweepOf(hush, minute, sh.label), rate, lower, 1, level), n = Math.round(rate * SYMBOL);
  const out = new Float32Array(sweep.length + SYMBOLS * n);
  out.set(sweep);
  for (let k = 0; k < SYMBOLS; k++) {
    // the nonce goes out as it is, since the reader has nothing to undo it with; the rest, shuffled
    const tone = k < plain ? nibbles[k] : shuffle(s, k - plain, sh)[nibbles[k]];
    const f = FIRST + tone * STEP - lower;
    for (let i = 0; i < n; i++) out[sweep.length + k * n + i] = Math.sin((2 * Math.PI * f * i) / rate) * hann(i, n) ** 0.25 * level;
  }
  return out;
}

// The fingerprints of the greetings heard in `pcm` (mono, -1 to 1, recorded at `rate`), each once, in the order heard. `minutes`
// are those a sender's clock may have been at, and `hushes` the keyed streams of every app key this build holds.
// Looks only at the last MAX_SECONDS, and gives up after a fixed number of tries, so noise cannot keep it busy.
export const decode = (pcm: Float32Array, rate: number, minutes: number[], hushes: Hush[]): Uint8Array[] =>
  decodeLevels(pcm, rate, minutes, hushes).map(h => h.id);

// The same, and with each fingerprint how loud its greeting came in: how far the tone of each symbol stood above the other
// tones of the same symbol (the room's noise in the same band), averaged over the greeting, in decibels from 0 to 60.
// It does not depend on how loud the recording is overall, only on the greeting against its room, so it is a rough
// guide to distance, which a phone's speaker, its case and the way it lies also change.
export const MAX_LEVEL = 60;
// `minute` and `nonce` are what the greeting was sent with, so that the same sound can be made again (`encode`).
// `hush` is which of the keyed streams given read it (its place in `hushes`).
// `drop` is the band it was read in (0 is the plain one).
export type Heard = { id: Uint8Array; level: number; minute: number; nonce: Uint8Array; hush: number; drop: number };
export const decodeLevels = (pcm: Float32Array, rate: number, minutes: number[], hushes: Hush[], drops: number[] = [0]): Heard[] =>
  finish(decodeLevelsSteps(pcm, rate, minutes, hushes, drops));
// The same, in steps: each `next()` does a small share of the work (about 10 ms of a phone's time) and the last one gives the answer, so that
// the thread that draws the screen can do its own work in between (lib/hello.ts).
export function* decodeLevelsSteps(pcm: Float32Array, rate: number, minutes: number[], hushes: Hush[], drops: number[] = [0]): Generator<void, Heard[], void> {
  const found = yield* decodeShapesSteps(pcm, rate, minutes, hushes, [GREETING], drops);
  return found.map(h => ({ id: h.data, level: h.level, minute: h.minute, nonce: h.nonce, hush: h.hush, drop: h.drop }));
}

// A frame of one of the `shapes` as it was heard: which shape (its place in the list given), its data, how loud (as above), and what it was
// sent with. Frames of different shapes can share a sweep, and then the check tells which it was.
export type Found = { shape: number; data: Uint8Array; level: number; minute: number; nonce: Uint8Array; hush: number; drop: number };
// `drops` are the bands to listen in, each as many Hz below the plain one; a frame is looked for in each in turn.
export const decodeShapes = (pcm: Float32Array, rate: number, minutes: number[], hushes: Hush[], shapes: Shape[], drops: number[] = [0]): Found[] =>
  finish(decodeShapesSteps(pcm, rate, minutes, hushes, shapes, drops));
function* decodeShapesSteps(pcm: Float32Array, rate: number, minutes: number[], hushes: Hush[], shapes: Shape[], drops: number[]): Generator<void, Found[], void> {
  const found: Found[] = [];
  for (const d of drops) if (Number.isFinite(d) && d >= 0 && d <= MAX_DROP) found.push(...(yield* decodeBand(pcm, rate, minutes, hushes, shapes, d)));
  return found;
}
function finish<T>(steps: Generator<void, T, void>): T {
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}
// How much work is done between two steps, counted in multiply-and-adds: about 10 ms on a phone.
const SLICE = 15000;

function* decodeBand(pcm: Float32Array, rate: number, minutes: number[], hushes: Hush[], shapes: Shape[], drop: number): Generator<void, Found[], void> {
  let work = 0;
  if (!check(rate) || !hushes.length || !minutes.length || !shapes.length) return [];
  const x0 = pcm.length > MAX_SECONDS * rate ? pcm.subarray(pcm.length - Math.floor(MAX_SECONDS * rate)) : pcm;
  const chirpN = Math.round(rate * CHIRP), symN = Math.round(rate * SYMBOL), frameOf = (sh: Shape) => chirpN + symbolsOf(sh) * symN;
  const shortest = Math.min(...shapes.map(frameOf)), longest = Math.max(...shapes.map(symbolsOf));
  if (x0.length < shortest) return [];

  // What was heard, without what is far below the band: twice differenced, so a hum or a voice cannot bury a greeting.
  const x = new Float32Array(x0.length);
  for (let i = 2; i < x.length; i++) {
    x[i] = x0[i] - 2 * x0[i - 1] + x0[i - 2];
    if (++work >= SLICE) { work = 0; yield; }
  }

  // How loud the band is, every 10 ms.
  const hop = Math.round(rate * 0.01), win = hop, hops = Math.floor((x0.length - win) / hop);
  const gates = GATE_TONES.map(f => f - drop);
  const gc = gates.map(f => Float32Array.from({ length: win }, (_, i) => Math.cos((2 * Math.PI * f * i) / rate)));
  const gs = gates.map(f => Float32Array.from({ length: win }, (_, i) => Math.sin((2 * Math.PI * f * i) / rate)));
  const env = new Float64Array(Math.max(0, hops));
  for (let j = 0; j < hops; j++) {
    const at = j * hop;
    let e = 0;
    for (let t = 0; t < gates.length; t++) {
      let re = 0, im = 0;
      for (let i = 0; i < win; i++) { const s = x0[at + i]; re += s * gc[t][i]; im += s * gs[t][i]; }
      e += re * re + im * im;
    }
    env[j] = e;
    if ((work += gates.length * win) >= SLICE) { work = 0; yield; }
  }
  const floor = Float64Array.from(env).sort()[Math.floor(env.length * 0.2)] ?? 0;
  const gate = Math.max(floor * POWER_RATIO, 1e-9);

  // The sweeps of every shape, minute and key that may be on the air, once each.
  type Pick = { sweep: Float32Array; norm: number; tries: { hush: number; minute: number; shape: number }[] };
  const picks = new Map<string, Pick>();
  for (let hi = 0; hi < hushes.length; hi++) {
    for (const minute of minutes) {
      for (let si = 0; si < shapes.length; si++) {
        const s = sweepOf(hushes[hi], minute, shapes[si].label), id = `${s.up}${s.from}`;
        let p = picks.get(id);
        if (!p) {
          const sweep = chirpSamples(s, rate, drop);
          let norm = 0; for (const v of sweep) norm += v * v;
          picks.set(id, (p = { sweep, norm: Math.sqrt(norm), tries: [] }));
          if ((work += 3 * sweep.length) >= SLICE) { work = 0; yield; }
        }
        p.tries.push({ hush: hi, minute, shape: si });
      }
    }
  }

  // How well a sweep fits the recording at `o`, from 0 to 1.
  const fit = (p: Pick, o: number) => {
    let c = 0, e = 0;
    for (let i = 0; i < chirpN; i++) { const v = x[o + i]; c += v * p.sweep[i]; e += v * v; }
    return e > 0 ? Math.abs(c) / (Math.sqrt(e) * p.norm * 3.4) : 0; // 3.4: what two differences do to a tone up here
  };
  const tones: Float32Array[] = [], toneSin: Float32Array[] = [];
  const m0 = Math.floor(symN * 0.2), m1 = Math.floor(symN * 0.8);
  for (let v = 0; v < TONES; v++) {
    const w = (2 * Math.PI * (FIRST + v * STEP - drop)) / rate;
    tones.push(Float32Array.from({ length: m1 - m0 }, (_, i) => Math.cos(w * (m0 + i)) * hann(i, m1 - m0)));
    toneSin.push(Float32Array.from({ length: m1 - m0 }, (_, i) => Math.sin(w * (m0 + i)) * hann(i, m1 - m0)));
    if ((work += 2 * (m1 - m0)) >= SLICE) { work = 0; yield; }
  }

  const found: Found[] = [];
  let j = 0;
  for (let attempts = 0; attempts < MAX_ATTEMPTS && j < env.length; attempts++) {
    while (j < env.length && env[j] <= gate) j++;
    if (j >= env.length) break;
    // The sweep begins a little before the band is first loud.
    const lo = Math.max(0, (j - 3) * hop), hi = Math.min(x.length - shortest, (j + 10) * hop);
    let next = j + 25;
    if (hi >= lo) {
      const scored: { p: Pick; at: number; score: number }[] = [];
      for (const p of picks.values()) {
        let best = 0, at = lo;
        for (let o = lo; o <= hi; o += 8) {
          const s = fit(p, o); if (s > best) { best = s; at = o; }
          if ((work += 2 * chirpN) >= SLICE) { work = 0; yield; }
        }
        let refined = at;
        for (let o = Math.max(lo, at - 8); o <= Math.min(hi, at + 8); o++) {
          const s = fit(p, o); if (s > best) { best = s; refined = o; }
          if ((work += 2 * chirpN) >= SLICE) { work = 0; yield; }
        }
        if (best >= MIN_SCORE) scored.push({ p, at: refined, score: best });
      }
      scored.sort((a, b) => b.score - a.score);
      for (const { p, at } of scored) {
        const start = at + chirpN;
        // The symbols are read once for the longest frame that fits, and each shape takes the first of them it needs.
        const read: number[] = [], db: number[] = [];
        const readTo = (count: number) => {
          for (let k = read.length; k < count; k++) {
            const base = start + k * symN + m0;
            let top = -1, pick = 0;
            const powers: number[] = [];
            for (let v = 0; v < TONES; v++) {
              let re = 0, im = 0;
              const c = tones[v], s = toneSin[v];
              for (let i = 0; i < c.length; i++) { const y = x[base + i]; re += y * c[i]; im += y * s[i]; }
              const power = re * re + im * im;
              powers.push(power);
              if (power > top) { top = power; pick = v; }
            }
            read.push(pick);
            const rest = powers.filter((_, v) => v !== pick).sort((a, b) => a - b);
            db.push(10 * Math.log10(Math.max(top, 1e-30) / Math.max(rest[rest.length >> 1], 1e-30)));
          }
        };
        let got: Found | null = null, took = 0;
        for (const t of p.tries) {
          const sh = shapes[t.shape], count = symbolsOf(sh);
          if (start + count * symN > x.length || count > longest) continue;
          const had = read.length;
          readTo(count);
          if ((work += (count - had) * TONES * 2 * (m1 - m0)) >= SLICE) { work = 0; yield; }
          const nonce = Uint8Array.from({ length: sh.nonce }, (_, i) => (read[2 * i] << 4) | read[2 * i + 1]);
          const s = stream(hushes[t.hush], t.minute, nonce, sh), P = payloadOf(sh), bytes = new Uint8Array(P);
          const nib = read.slice(sh.nonce * 2, count).map((tone, k) => shuffle(s, k, sh).indexOf(tone));
          for (let i = 0; i < P; i++) bytes[i] = ((nib[2 * i] << 4) | nib[2 * i + 1]) ^ s[i];
          if (crc16(bytes, sh.data) === ((bytes[sh.data] << 8) | bytes[sh.data + 1])) {
            const level = Math.min(MAX_LEVEL, Math.max(0, db.slice(0, count).reduce((a, b) => a + b, 0) / count));
            got = { shape: t.shape, data: bytes.slice(0, sh.data), level, minute: t.minute, nonce, hush: t.hush, drop };
            took = frameOf(sh);
            break;
          }
        }
        if (got) {
          const g = got;
          if (!found.some(f => f.shape === g.shape && f.data.every((v, i) => v === g.data[i]) && f.nonce.every((v, i) => v === g.nonce[i]))) found.push(g);
          next = Math.floor((at + took) / hop); // past this frame
          break;
        }
      }
    }
    j = next;
  }
  return found;
}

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
