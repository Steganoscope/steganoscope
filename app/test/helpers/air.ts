// The greeting's modem as the Node tests have it: the JS reference (src/lib/chirp.ts) behind the same `Air` the app gets from the native core
// (native/core/chirp.cpp), so that the greeting and feedback run here against it, with two simulated phones sharing the air.
import { decodeShapes, encodeShape, fromPcm16, replayShape, toPcm16, type Hush, type Shape } from '../../src/lib/chirp.ts';
import type { Air } from '../../src/lib/air.ts';
import { pack, SHAPES, unpack, type Frame, type HeardFrame } from '../../src/lib/feedback.ts';

export function referenceAir(hushes: Hush[]): Air {
  return {
    keys: hushes.length,
    make: (shape, data, minute, nonce, rate, tune) => toPcm16(encodeShape(shape, data, minute, nonce, hushes[0], rate, tune)),
    replay: (shape, data, minute, nonce, key, rate, gain) => toPcm16(replayShape(shape, data, minute, nonce, hushes[key], rate, gain)),
    read: (samples, rate, minutes, shapes, drops) => decodeShapes(fromPcm16(samples), rate, minutes, hushes, shapes, drops),
  };
}

// The same, answering later (as the native core does, on another thread): every answer is a promise.
export function laterAir(air: Air, counts: { reads: number } = { reads: 0 }): Air {
  return {
    keys: air.keys,
    make: async (...a) => air.make(...a),
    replay: async (...a) => air.replay(...a),
    read: async (...a) => { counts.reads++; return air.read(...a); },
  };
}

// The sound of a frame and the frames in a recording, as samples between -1 and 1 (what the modem tests of feedback look at).
export function sendFrame(f: Frame, minute: number, nonce: Uint8Array, hush: Hush, rate: number): Float32Array {
  const { shape, data } = pack(f);
  return encodeShape(SHAPES[shape], data, minute, nonce, hush, rate);
}
export function replayFrame(f: Frame, minute: number, nonce: Uint8Array, hush: Hush, rate: number, gain: number): Float32Array {
  const { shape, data } = pack(f);
  return replayShape(SHAPES[shape], data, minute, nonce, hush, rate, gain);
}
export function hearFrames(pcm: Float32Array, rate: number, minutes: number[], hushes: Hush[]): HeardFrame[] {
  const out: HeardFrame[] = [];
  for (const h of decodeShapes(pcm, rate, minutes, hushes, SHAPES)) {
    const frame = unpack(h.shape, h.data);
    if (frame) out.push({ frame, level: h.level, minute: h.minute, nonce: h.nonce, hush: h.hush });
  }
  return out;
}
export type { Shape };
