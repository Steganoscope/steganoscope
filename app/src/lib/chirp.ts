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

const FIRST = 17600, STEP = 100, TONES = 16, SYMBOL = 0.08, CHIRP = 0.06, LEVEL = 0.8;
const CHIRP_BASE = 17500, CHIRP_SPAN = 2100;
const PAYLOAD = ID_BYTES + 2; // the fingerprint and its check
const SYMBOLS = NONCE_BYTES * 2 + PAYLOAD * 2;
const STREAM = PAYLOAD + (PAYLOAD * 2) * (TONES - 1); // bytes of mask, then fifteen for each tone shuffle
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
function sweepOf(hush: Hush, minute: number): Sweep {
  const h = hush(minute, EMPTY, 2);
  return { up: (h[0] & 1) === 1, from: CHIRP_BASE + (h[1] % 3) * 200 };
}
function chirpSamples(s: Sweep, rate: number, shift = 0, scale = 1): Float32Array {
  const n = Math.round(rate * CHIRP), T = n / rate, from = s.from - shift, a = s.up ? from : from + CHIRP_SPAN, b = s.up ? from + CHIRP_SPAN : from;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    out[i] = Math.sin(2 * Math.PI * (a * t + ((b - a) * t * t) / (2 * T))) * hann(i, n) * LEVEL * scale;
  }
  return out;
}

// The tone each symbol is sent on: shuffled, symbol by symbol, by the keyed stream.
function shuffle(stream: Uint8Array, symbol: number): number[] {
  const p = Array.from({ length: TONES }, (_, i) => i), base = PAYLOAD + symbol * (TONES - 1);
  for (let i = TONES - 1, k = 0; i > 0; i--, k++) {
    const j = stream[base + k] % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}
function stream(hush: Hush, minute: number, nonce: Uint8Array): Uint8Array {
  const s = hush(minute, nonce, STREAM);
  if (s.length < STREAM) throw new Error('the keyed stream is too short');
  return s;
}

// The sound of a greeting: `id` (8 bytes, the fingerprint of the phone's public key), for the minute, with a fresh two-byte nonce.
export function encode(id: Uint8Array, minute: number, nonce: Uint8Array, hush: Hush, rate: number): Float32Array {
  return make(id, minute, nonce, hush, rate, 0, 1);
}

// A greeting as it was heard, played back where people can hear it: the very same sound (the same sweep and tones in the same order),
// lowered by REPLAY_SHIFT, so that the band of 17.6 to 19.1 kHz becomes 1.6 to 3.1 kHz, and at most `gain` (0 to 1) of the full scale. The
// phones' own readers do not take it for a greeting, as it is far below the band they listen in.
export function replay(id: Uint8Array, minute: number, nonce: Uint8Array, hush: Hush, rate: number, gain: number): Float32Array {
  return make(id, minute, nonce, hush, rate, REPLAY_SHIFT, Number.isFinite(gain) ? Math.min(1, Math.max(0, gain)) : 0);
}

function make(id: Uint8Array, minute: number, nonce: Uint8Array, hush: Hush, rate: number, shift: number, scale: number): Float32Array {
  if (id.length !== ID_BYTES) throw new Error(`a greeting carries ${ID_BYTES} bytes`);
  if (nonce.length !== NONCE_BYTES) throw new Error(`a nonce is ${NONCE_BYTES} bytes`);
  if (!check(rate)) throw new Error('this sample rate cannot carry the band');
  const s = stream(hush, minute, nonce);
  const bytes = new Uint8Array(PAYLOAD), crc = crc16(id, ID_BYTES);
  bytes.set(id);
  bytes[ID_BYTES] = crc >> 8; bytes[ID_BYTES + 1] = crc & 255;
  const nibbles: number[] = [];
  for (const b of nonce) nibbles.push(b >> 4, b & 15);
  for (let i = 0; i < PAYLOAD; i++) {
    const m = bytes[i] ^ s[i];
    nibbles.push(m >> 4, m & 15);
  }
  const sweep = chirpSamples(sweepOf(hush, minute), rate, shift, scale), n = Math.round(rate * SYMBOL);
  const out = new Float32Array(sweep.length + SYMBOLS * n);
  out.set(sweep);
  for (let k = 0; k < SYMBOLS; k++) {
    // the nonce goes out as it is, since the reader has nothing to undo it with; the rest, shuffled
    const tone = k < NONCE_BYTES * 2 ? nibbles[k] : shuffle(s, k - NONCE_BYTES * 2)[nibbles[k]];
    const f = FIRST + tone * STEP - shift;
    for (let i = 0; i < n; i++) out[sweep.length + k * n + i] = Math.sin((2 * Math.PI * f * i) / rate) * hann(i, n) ** 0.25 * LEVEL * scale;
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
export type Heard = { id: Uint8Array; level: number; minute: number; nonce: Uint8Array; hush: number };
export function decodeLevels(pcm: Float32Array, rate: number, minutes: number[], hushes: Hush[]): Heard[] {
  if (!check(rate) || !hushes.length || !minutes.length) return [];
  const x0 = pcm.length > MAX_SECONDS * rate ? pcm.subarray(pcm.length - Math.floor(MAX_SECONDS * rate)) : pcm;
  const chirpN = Math.round(rate * CHIRP), symN = Math.round(rate * SYMBOL), frameN = chirpN + SYMBOLS * symN;
  if (x0.length < frameN) return [];

  // What was heard, without what is far below the band: twice differenced, so a hum or a voice cannot bury a greeting.
  const x = new Float32Array(x0.length);
  for (let i = 2; i < x.length; i++) x[i] = x0[i] - 2 * x0[i - 1] + x0[i - 2];

  // How loud the band is, every 10 ms.
  const hop = Math.round(rate * 0.01), win = hop, hops = Math.floor((x0.length - win) / hop);
  const gc = GATE_TONES.map(f => Float32Array.from({ length: win }, (_, i) => Math.cos((2 * Math.PI * f * i) / rate)));
  const gs = GATE_TONES.map(f => Float32Array.from({ length: win }, (_, i) => Math.sin((2 * Math.PI * f * i) / rate)));
  const env = new Float64Array(Math.max(0, hops));
  for (let j = 0; j < hops; j++) {
    const at = j * hop;
    let e = 0;
    for (let t = 0; t < GATE_TONES.length; t++) {
      let re = 0, im = 0;
      for (let i = 0; i < win; i++) { const s = x0[at + i]; re += s * gc[t][i]; im += s * gs[t][i]; }
      e += re * re + im * im;
    }
    env[j] = e;
  }
  const floor = Float64Array.from(env).sort()[Math.floor(env.length * 0.2)] ?? 0;
  const gate = Math.max(floor * POWER_RATIO, 1e-9);

  // The sweeps of every minute and key that may be on the air, once each.
  type Pick = { sweep: Float32Array; norm: number; tries: { hush: number; minute: number }[] };
  const picks = new Map<string, Pick>();
  hushes.forEach((h, hi) => {
    for (const minute of minutes) {
      const s = sweepOf(h, minute), id = `${s.up}${s.from}`;
      let p = picks.get(id);
      if (!p) {
        const sweep = chirpSamples(s, rate);
        let norm = 0; for (const v of sweep) norm += v * v;
        picks.set(id, (p = { sweep, norm: Math.sqrt(norm), tries: [] }));
      }
      p.tries.push({ hush: hi, minute });
    }
  });

  // How well a sweep fits the recording at `o`, from 0 to 1.
  const fit = (p: Pick, o: number) => {
    let c = 0, e = 0;
    for (let i = 0; i < chirpN; i++) { const v = x[o + i]; c += v * p.sweep[i]; e += v * v; }
    return e > 0 ? Math.abs(c) / (Math.sqrt(e) * p.norm * 3.4) : 0; // 3.4: what two differences do to a tone up here
  };
  const tones: Float32Array[] = [], toneSin: Float32Array[] = [];
  const m0 = Math.floor(symN * 0.2), m1 = Math.floor(symN * 0.8);
  for (let v = 0; v < TONES; v++) {
    const w = (2 * Math.PI * (FIRST + v * STEP)) / rate;
    tones.push(Float32Array.from({ length: m1 - m0 }, (_, i) => Math.cos(w * (m0 + i)) * hann(i, m1 - m0)));
    toneSin.push(Float32Array.from({ length: m1 - m0 }, (_, i) => Math.sin(w * (m0 + i)) * hann(i, m1 - m0)));
  }

  const found: Heard[] = [];
  let j = 0;
  for (let attempts = 0; attempts < MAX_ATTEMPTS && j < env.length; attempts++) {
    while (j < env.length && env[j] <= gate) j++;
    if (j >= env.length) break;
    // The sweep begins a little before the band is first loud.
    const lo = Math.max(0, (j - 3) * hop), hi = Math.min(x.length - frameN, (j + 10) * hop);
    let next = j + 25;
    if (hi >= lo) {
      const scored: { p: Pick; at: number; score: number }[] = [];
      for (const p of picks.values()) {
        let best = 0, at = lo;
        for (let o = lo; o <= hi; o += 8) { const s = fit(p, o); if (s > best) { best = s; at = o; } }
        let refined = at;
        for (let o = Math.max(lo, at - 8); o <= Math.min(hi, at + 8); o++) { const s = fit(p, o); if (s > best) { best = s; refined = o; } }
        if (best >= MIN_SCORE) scored.push({ p, at: refined, score: best });
      }
      scored.sort((a, b) => b.score - a.score);
      for (const { p, at } of scored) {
        const start = at + chirpN, read: number[] = [];
        let decibels = 0;
        for (let k = 0; k < SYMBOLS; k++) {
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
          decibels += 10 * Math.log10(Math.max(top, 1e-30) / Math.max(rest[rest.length >> 1], 1e-30));
        }
        const level = Math.min(MAX_LEVEL, Math.max(0, decibels / SYMBOLS));
        const nonce = Uint8Array.of((read[0] << 4) | read[1], (read[2] << 4) | read[3]);
        let got: { id: Uint8Array; minute: number; hush: number } | null = null;
        for (const t of p.tries) {
          const s = stream(hushes[t.hush], t.minute, nonce), bytes = new Uint8Array(PAYLOAD);
          const nib = read.slice(NONCE_BYTES * 2).map((tone, k) => shuffle(s, k).indexOf(tone));
          for (let i = 0; i < PAYLOAD; i++) bytes[i] = ((nib[2 * i] << 4) | nib[2 * i + 1]) ^ s[i];
          if (crc16(bytes, ID_BYTES) === ((bytes[ID_BYTES] << 8) | bytes[ID_BYTES + 1])) { got = { id: bytes.slice(0, ID_BYTES), minute: t.minute, hush: t.hush }; break; }
        }
        if (got) {
          const id = got.id;
          if (!found.some(f => f.id.every((v, i) => v === id[i]) && f.nonce[0] === nonce[0] && f.nonce[1] === nonce[1])) found.push({ id, level, minute: got.minute, nonce, hush: got.hush });
          next = Math.floor((at + frameN) / hop); // past this greeting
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
