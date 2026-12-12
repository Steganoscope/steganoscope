// The sizes a photo is offered in before it is broadcast. No React Native imports, so it is tested in
// Node (test/levels.test.ts).

// From the sizes of the versions made, smallest first, which ones to offer, and which to start on.
// A version less than a sixth bigger than the one before is left out: it would look the same and take as long.
// How large a version is does not matter: a long broadcast is the sender's choice. `start` is the version
// closest to the middle one, the choice before there were any. Fewer than two left means there is nothing to choose.
export function offer(sizes: number[], margin = 0.15): { keep: number[]; start: number } {
  const keep: number[] = [];
  sizes.forEach((size, i) => {
    if (keep.length === 0 || size >= sizes[keep[keep.length - 1]] * (1 + margin)) keep.push(i);
  });
  let start = 0;
  keep.forEach((k, i) => { if (Math.abs(k - 1) <= Math.abs(keep[start] - 1)) start = i; });
  return { keep, start };
}

// How large the icon on a button is drawn: the three versions, smallest first, each with a larger icon than the one before, so
// the icon itself says which is bigger. Anything else is held to the nearest of the three.
const ICON_SIZES = [22, 30, 40];
export const iconSize = (level: number) => ICON_SIZES[Math.min(ICON_SIZES.length - 1, Math.max(0, Math.round(level)))];
