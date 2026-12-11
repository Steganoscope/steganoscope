// Video in rungs: the same clip at larger sizes, each rung whole and standing alone, as with sound (soundrungs.ts). The
// header's `levels` is `video:` and one `WxHxF` for each rung, the smallest first (width, height, frames in each group,
// a group being 1.024 seconds long, as long as a piece of sound, so that the two stay together); the
// segments are the groups of the first rung, one for each second, then those of the next, every rung of as many. No
// React Native imports, so it is tested in Node (test/videorungs.test.ts).

export type VideoRung = { width: number; height: number; frames: number };

// Tiny clips: the sides stop where the largest measured rung does, a little over it.
const MAX_RUNGS = 4, MAX_SIDE = 640, MAX_FRAMES = 30;

export const levelsOfVideo = (rungs: VideoRung[]) => `video:${rungs.map(r => `${r.width}x${r.height}x${r.frames}`).join(',')}`;

// The rungs `levels` names and how many seconds each has, or null if it does not name rungs of video, is not as the format
// says, or the segments do not divide among them.
export function parseVideo(levels: string, segments: number): { rungs: VideoRung[]; count: number } | null {
  const m = /^video:([0-9x,]{1,120})$/.exec(levels);
  if (!m) return null;
  const rungs: VideoRung[] = [];
  for (const text of m[1].split(',')) {
    const r = /^([0-9]{1,4})x([0-9]{1,4})x([0-9]{1,2})$/.exec(text);
    if (!r || rungs.length >= MAX_RUNGS) return null;
    const rung = { width: Number(r[1]), height: Number(r[2]), frames: Number(r[3]) };
    if (rung.width < 1 || rung.width > MAX_SIDE || rung.height < 1 || rung.height > MAX_SIDE || rung.frames < 1 || rung.frames > MAX_FRAMES) return null;
    const last = rungs[rungs.length - 1];
    if (last && rung.width * rung.height <= last.width * last.height) return null;
    rungs.push(rung);
  }
  if (segments < rungs.length || segments % rungs.length !== 0) return null;
  return { rungs, count: segments / rungs.length };
}

// How long a clip plays, in milliseconds: its groups of one rung, 1.024 seconds each. 0 if the header does not describe a clip.
export function videoMs(levels: string, segments: number): number {
  const v = parseVideo(levels, segments);
  return v ? Math.round(v.count * 1024) : 0;
}
