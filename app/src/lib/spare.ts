// How much spare to send with sound, as the speed and the size of a code are changed. Sound has to keep up with
// itself, so what is sent beyond the sound competes with it: when the channel carries little more than the sound, a
// large spare slows the first pass down (found with the benchmark's `tune` mode, native/core/bench.cpp). The spare is
// what the channel has room for, up to the most that is ever sent. No React Native imports, so it is tested in Node
// (test/spare.test.ts).

// The least and the most, in per cent of each piece; the most is what sound has always been sent with.
const LEAST = 25, MOST = 80;
// Of the codes drawn, the share that is not the header (one in HEADER_EVERY in native/core/stream.hpp).
const BODY = 0.95;
// The share of the room that is used.
const USE = 0.8;

// `speed` codes a second of `block` bytes each, for sound of `bytesPerSecond`.
export const soundSpare = (speed: number, block: number, bytesPerSecond: number): number => {
  if (!(bytesPerSecond > 0)) return MOST;
  const room = (speed * block * BODY) / bytesPerSecond - 1;
  return Math.min(MOST, Math.max(LEAST, Math.round(100 * USE * room)));
};
