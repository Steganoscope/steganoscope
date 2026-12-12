// A clip that has all arrived, as what an mp4 is made from: the two parameter sets, the picture size, the pictures of each second and its
// sound. Null if a second is missing, is not a group, or was made with other parameter sets than the first. No React Native imports, so it is
// tested in Node (test/videosave.test.ts).
import type { Item } from './receive.ts';
import { soundView } from './soundrungs.ts';
import { parseGroup } from './videogroup.ts';
import { parseVideo } from './videorungs.ts';

export type Whole = { width: number; height: number; sps: Uint8Array; pps: Uint8Array; groups: Uint8Array[][]; audio: Uint8Array[] };

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export function clipOf(item: Item): Whole | null {
  const rung = parseVideo(item.header.levels, item.header.segments)?.rungs[0];
  if (!rung) return null;
  const parts = soundView(item).parts;
  if (!parts.length || parts.some(p => !p)) return null;
  const groups: Uint8Array[][] = [], audio: Uint8Array[] = [];
  let first: ReturnType<typeof parseGroup> = null;
  for (const part of parts) {
    const g = parseGroup(part!);
    if (!g) return null;
    if (!first) first = g;
    else if (!same(g.sps, first.sps) || !same(g.pps, first.pps)) return null;
    groups.push(g.frames);
    audio.push(g.audio);
  }
  return first && { width: rung.width, height: rung.height, sps: first.sps, pps: first.pps, groups, audio };
}
