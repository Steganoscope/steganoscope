// Sound in rungs: the same clip encoded again at lower rates, each rung whole and standing alone, so that a listener
// can start at once from the lowest and hear the better ones as they arrive (docs/protocol.md, Sound). The header's
// `levels` is `kbps:` and the rates, lowest first; the segments are the pieces of the lowest rung, then those of the
// next, and so on, every rung of as many pieces. No React Native imports, so it is tested in Node
// (test/soundrungs.test.ts).
import { MAX_HOLE } from './buffering.ts';
import type { Item } from './receive.ts';
import { parseVideo } from './videorungs.ts';

// The rungs made, and the rate each is encoded at (the encoder takes 8 kbit/s only at 8 or 11 kHz, 16 at 24 kHz,
// 32 at 32 kHz and 64 at 48 kHz; all in whole kilohertz, so that every piece is 1.024 seconds).
export const KBPS = [8, 16, 32];
export const SAMPLE_RATE: Record<number, number> = { 8: 8000, 16: 24000, 32: 32000, 64: 48000 };
// A sound of fewer pieces than this is sent as one rung.
export const MIN_PIECES = 8;
// How many times in a loop the lowest rung goes round: measured with the benchmark's `rungs` mode (native/core/bench.cpp),
// where fewer rounds left a listener waiting for pieces, and more made the loop longer for little.
export const LOW_ROUNDS = 6;
const MAX_RUNGS = 4, MAX_KBPS = 320;

export const levelsOfKbps = (kbps: number[]) => `kbps:${kbps.join(',')}`;

// The rungs `levels` names and how many pieces each has, or null if it does not name rungs, is not as the format says,
// or the segments do not divide among them.
export function parseKbps(levels: string, segments: number): { kbps: number[]; count: number } | null {
  const m = /^kbps:([0-9,]{1,40})$/.exec(levels);
  if (!m) return null;
  const kbps: number[] = [];
  for (const text of m[1].split(',')) {
    if (!/^[0-9]{1,3}$/.test(text)) return null;
    const rate = Number(text);
    if (rate < 1 || rate > MAX_KBPS || (kbps.length && rate <= kbps[kbps.length - 1]) || kbps.length >= MAX_RUNGS) return null;
    kbps.push(rate);
  }
  if (segments < kbps.length || segments % kbps.length !== 0) return null;
  return { kbps, count: segments / kbps.length };
}

// How many rungs a clip has and how many seconds in each, whether it is sound or video: the rest of this file serves both,
// for both are cut into pieces of a second, in time order, one set of pieces for each rung.
export function rungsOf(levels: string, segments: number): { rungs: number; count: number } | null {
  const s = parseKbps(levels, segments);
  if (s) return { rungs: s.kbps.length, count: s.count };
  const v = parseVideo(levels, segments);
  return v && { rungs: v.rungs.length, count: v.count };
}

// Sound starts where the lowest rung came in, not at whatever piece came first: that rung goes round several times a
// loop, in time order, faster than it plays, so from there on it stays ahead of the play head, where a piece of another
// rung has nothing of its neighbours coming with it.
// What a listener has: one piece for each second of the clip, the best rung that has arrived for it. A sound of one rung
// is returned as it is.
export function soundView(item: Item): Item {
  const rungs = rungsOf(item.header.levels, item.parts.length);
  if (!rungs) return item;
  const { rungs: n, count } = rungs;
  const parts: (Uint8Array | undefined)[] = [];
  for (let t = 0; t < count; t++) {
    let best: Uint8Array | undefined;
    for (let r = n - 1; r >= 0 && !best; r--) best = item.parts[r * count + t];
    parts.push(best);
  }
  return { ...item, parts, got: parts.filter(Boolean).length, first: (item.low ?? item.first) % count, latest: item.latest % count };
}

// How clear each second of the clip is, from 0 for the lowest rung to 1 for the top one, and undefined where nothing has
// come: what the sound view draws it by. A sound of one rung is as clear as it gets.
export function soundClarity(item: Item): (number | undefined)[] {
  const rungs = rungsOf(item.header.levels, item.parts.length);
  if (!rungs) return item.parts.map(p => (p ? 1 : undefined));
  const { rungs: n, count } = rungs, out: (number | undefined)[] = [];
  for (let t = 0; t < count; t++) {
    let best = -1;
    for (let r = n - 1; r >= 0 && best < 0; r--) if (item.parts[r * count + t]) best = r;
    out.push(best < 0 ? undefined : n === 1 ? 1 : best / (n - 1));
  }
  return out;
}

// The seconds missing between seconds that have come, as numbers of pieces of the sound view: no more in a row than the
// player leaves out (MAX_HOLE). What is missing at an edge, or in a longer stretch, is what is yet to arrive, not a hole.
export function soundHoles(item: Item): number[] {
  const out: number[] = [];
  let run: number[] = [], seen = false;
  soundView(item).parts.forEach((part, k) => {
    if (part) { if (seen && run.length <= MAX_HOLE) out.push(...run); run = []; seen = true; }
    else if (seen) run.push(k);
  });
  return out;
}

// The order a loop is sent in, as numbers of segments: the entries of each rung, in time order, spread evenly over the
// loop, the lowest rung going round LOW_ROUNDS times and the others once. Empty for a sound of one rung.
export function soundSchedule(count: number, rungs: number): number[] {
  if (rungs < 2) return [];
  const entries: { at: number; rung: number; segment: number }[] = [];
  for (let r = 0; r < rungs; r++) {
    const total = count * (r === 0 ? LOW_ROUNDS : 1);
    for (let e = 0; e < total; e++) entries.push({ at: (e + 0.5) / total, rung: r, segment: r * count + (e % count) });
  }
  entries.sort((a, b) => a.at - b.at || a.rung - b.rung);
  return entries.map(e => e.segment);
}
