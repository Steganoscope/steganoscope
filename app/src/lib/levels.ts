// The sizes a photo is offered in before it is broadcast. No React Native imports, so it is tested in
// Node (test/levels.test.ts).

// Bytes of content that arrive in a second at the broadcast screen's starting speed of 10 codes a second:
// a code holds 700 B, less the headers and the spare. An estimate, so the screen says "about".
export const USEFUL = 5500;
export const seconds = (bytes: number) => Math.max(1, Math.round(bytes / USEFUL));

// From the sizes of the versions made, smallest first, which ones to offer, and which to start on.
// A version that is too large to send, or less than a sixth bigger than the one before, is left out:
// it would look the same and take as long. `start` is the version closest to the middle one, the
// choice before there were any. Fewer than two left means there is nothing to choose.
export function offer(sizes: number[], most: number, margin = 0.15): { keep: number[]; start: number } {
  const keep: number[] = [];
  sizes.forEach((size, i) => {
    if (size > most) return;
    if (keep.length === 0 || size >= sizes[keep[keep.length - 1]] * (1 + margin)) keep.push(i);
  });
  let start = 0;
  keep.forEach((k, i) => { if (Math.abs(k - 1) <= Math.abs(keep[start] - 1)) start = i; });
  return { keep, start };
}
