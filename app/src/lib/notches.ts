// What the two sliders of the broadcast screen offer. Both start at their middle.
// No React Native imports, so it is tested in Node (test/notches.test.ts).

// How much one code holds, in bytes, from the thinnest to the densest: what the largest QR code holds (MAX_B in
// native/core/stream.hpp). Each notch is about one and a half times the one before.
export const BLOCKS = [250, 375, 560, 840, 1260, 1890, 2830];

// Codes per second, each notch a fifth to a third above the one before. A phone camera reading a screen
// catches every code up to about eight a second, and some of those sent faster.
export const SPEEDS = [4, 5, 6, 8, 10, 12, 15];

// The densities that make different codes (what already fits in one code looks the same at any higher density),
// an odd number of them so that the slider always has a notch in the middle: with an even number, the thinnest
// goes, which leaves the densest, the one that makes the fewest codes.
export const offered = (total: number): number[] => {
  const different = BLOCKS.filter((_, i) => i === 0 || BLOCKS[i - 1] < total).length;
  return BLOCKS.slice(different % 2 ? 0 : 1, different);
};

// Both sliders start in the middle of what they offer, whatever is sent: sound and text are used as they arrive,
// so they lose more to a missed code, and a picture then has room to go either way.
export const START_SPEED = SPEEDS[(SPEEDS.length - 1) / 2];
export const startBlock = (total: number): number => {
  const list = offered(total);
  return list[(list.length - 1) / 2];
};
