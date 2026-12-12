// How a picture is made into rungs, tiles and a loop (docs/protocol.md, Pictures). Every rung is a whole picture of its
// own size, cut into tiles; the sender names the tiles in an order that sharpens the picture for whoever joins at any
// moment: the tiles of a rung spread over the picture, and the small rungs round several times. No React Native
// imports, so it is tested in Node (test/ladder.test.ts).
import type { Rung } from './layers.ts';

export type Planned = Omit<Rung, 'first'>;

// The long sides of the rungs below the largest. One is left out where the next is hardly bigger: a rung is worth its
// bytes when it is at least this much smaller than the one above.
export const STEPS = [320, 800], STEP_RATIO = 1.8;
// The long sides the preview in the header is tried at, the largest that fits first, and how many bytes it may be.
export const PREVIEW_SIDES = [64, 48, 40, 32], PREVIEW_BYTES = 1000;
// The most times a sender is told to name one segment, for each segment there is (the same as in the core).
export const MAX_SIDE_REPEATS = 8;
// What the repeats of the small rungs may add to a loop, as a share of its bytes.
export const REPEAT_SHARE = 0.25;

const up16 = (n: number) => Math.ceil(n / 16) * 16;

function cut(width: number, height: number): Planned {
  const tile = Math.max(160, up16(Math.max(width, height) / 6));
  return { width, height, tile, cols: Math.ceil(width / tile), rows: Math.ceil(height / tile) };
}

// The rungs of a picture of `width` by `height`, smallest first, the picture itself last.
export function plan(width: number, height: number): Planned[] {
  const long = Math.max(width, height), rungs: Planned[] = [];
  for (const side of STEPS)
    if (side * STEP_RATIO <= long) rungs.push(cut(Math.max(1, Math.round((width * side) / long)), Math.max(1, Math.round((height * side) / long))));
  rungs.push(cut(width, height));
  return rungs;
}

// What goes in the header: one `WxHxT` for each rung.
export const levelsOf = (rungs: Planned[]) => rungs.map(r => `${r.width}x${r.height}x${r.tile}`).join(',');

// The tiles of a grid in an order that spreads: the grid's points taken in the order of the Halton sequence (bases 2
// and 3) scaled to it, which leaves no part of the picture long without a tile, wherever the run starts. Tiles that
// the sequence passes over are taken at the end in the order they come.
export function spread(cols: number, rows: number): number[] {
  const n = cols * rows, seen = new Set<number>(), order: number[] = [];
  const halton = (i: number, base: number) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); } return r; };
  for (let i = 1; order.length < n && i < 64 * n; i++) {
    const t = Math.floor(halton(i, 3) * rows) * cols + Math.floor(halton(i, 2) * cols);
    if (!seen.has(t)) { seen.add(t); order.push(t); }
  }
  for (let t = 0; t < n; t++) if (!seen.has(t)) order.push(t);
  return order;
}

// The order of a loop, as numbers of segments from 0: `sizes` are the bytes of the segments, the tiles of each rung
// following those of the one before. The small rungs come round more than once, twice as often with each step down,
// as long as that adds no more than REPEAT_SHARE of the bytes; the copies of a rung are spread evenly over the loop,
// each going through its tiles in the spread order, so that a stretch of a bit more than 1/m of the loop has all of a
// rung that comes round m times, and a spread share of any other.
export function schedule(rungs: Planned[], sizes: number[]): number[] {
  const firsts: number[] = [];
  rungs.reduce((n, r) => (firsts.push(n), n + r.cols * r.rows), 0);
  const bytes = rungs.map((r, i) => sizes.slice(firsts[i], firsts[i] + r.cols * r.rows).reduce((a, b) => a + b, 0));
  const base = bytes.reduce((a, b) => a + b, 0), times = rungs.map(() => 1);
  let extra = 0;
  for (let i = 0; i < rungs.length - 1; i++) {  // the smallest first: it costs least, and a joiner needs it most
    let m = 2 ** (rungs.length - 1 - i);
    while (m > 1 && extra + (m - 1) * bytes[i] > REPEAT_SHARE * base) m--;
    times[i] = m;
    extra += (m - 1) * bytes[i];
  }
  const entries: { at: number; rung: number; segment: number }[] = [];
  rungs.forEach((r, i) => {
    const order = spread(r.cols, r.rows), count = order.length * times[i];
    for (let e = 0; e < count; e++) entries.push({ at: (e + 0.5) / count, rung: i, segment: firsts[i] + order[e % order.length] });
  });
  entries.sort((a, b) => a.at - b.at || a.rung - b.rung);
  return entries.map(e => e.segment);
}
