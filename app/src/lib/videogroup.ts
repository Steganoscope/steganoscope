// A second of video and the sound that goes with it, as one segment of a broadcast (docs/protocol.md, Video). Every group
// stands alone: it holds the parameter sets the decoder needs, so a viewer who joins anywhere starts at the next
// group; the first frame is a key frame and the rest follow it in order, one after the other, each as long as the rung's
// rate says. No React Native imports, so it is tested in Node (test/videogroup.test.ts).
//
//   byte 0       version (1)
//   byte 1       the length of the sequence parameter set, 1 to 255, then that many bytes
//   next byte    the length of the picture parameter set, 1 to 255, then that many bytes
//   next byte    the number of frames, 1 to MAX_FRAMES
//   then         two bytes for each frame: its length, 1 to 65535, most significant first
//   then         two bytes: the length of the sound, 0 to 65535
//   then         the frames, then the sound
//
// The frames are as the encoder wrote them in an mp4, each NAL unit behind four bytes of its length. A group that is not
// exactly this, or is larger than MAX_GROUP, is not read.

export const VERSION = 1;
// Frames in a group: a second of the fastest rung allowed (30 a second), and a little over.
export const MAX_FRAMES = 30;
// The most bytes a group may be: below the 64 KiB of a unit, which has the seal to carry as well. The heaviest second
// measured, of a rung twice the size of the largest sent, was 26 KB.
export const MAX_GROUP = 60000;

export type Group = { sps: Uint8Array; pps: Uint8Array; frames: Uint8Array[]; audio: Uint8Array };

export function packGroup(g: Group): Uint8Array {
  if (!g.sps.length || g.sps.length > 255 || !g.pps.length || g.pps.length > 255) throw new Error('A group needs both parameter sets.');
  if (!g.frames.length || g.frames.length > MAX_FRAMES) throw new Error('A group is from one to thirty frames.');
  if (g.audio.length > 65535 || g.frames.some(f => !f.length || f.length > 65535)) throw new Error('A frame or the sound of a group is too large.');
  const head = 2 + g.sps.length + 1 + g.pps.length + 1 + 2 * g.frames.length + 2;
  const size = head + g.frames.reduce((n, f) => n + f.length, 0) + g.audio.length;
  if (size > MAX_GROUP) throw new Error('A group of video is too large.');
  const out = new Uint8Array(size);
  let at = 0;
  const put = (b: Uint8Array) => { out.set(b, at); at += b.length; };
  const u16 = (n: number) => { out[at++] = n >> 8; out[at++] = n & 255; };
  out[at++] = VERSION;
  out[at++] = g.sps.length; put(g.sps);
  out[at++] = g.pps.length; put(g.pps);
  out[at++] = g.frames.length;
  for (const f of g.frames) u16(f.length);
  u16(g.audio.length);
  for (const f of g.frames) put(f);
  put(g.audio);
  return out;
}

// The group in `b`, or null if it is not exactly one. What it returns are views into `b`. Every size is checked against
// what is there before anything is made of it.
export function parseGroup(b: Uint8Array): Group | null {
  if (b.length < 8 || b.length > MAX_GROUP || b[0] !== VERSION) return null;
  let at = 1;
  const take = (n: number) => { const s = b.subarray(at, at + n); at += n; return s; };
  const spsLength = b[at++];
  if (!spsLength || at + spsLength >= b.length) return null;
  const sps = take(spsLength);
  const ppsLength = b[at++];
  if (!ppsLength || at + ppsLength >= b.length) return null;
  const pps = take(ppsLength);
  const count = b[at++];
  if (!count || count > MAX_FRAMES || at + 2 * count + 2 > b.length) return null;
  const sizes: number[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    const n = (b[at] << 8) | b[at + 1];
    at += 2;
    if (!n) return null;
    sizes.push(n);
    total += n;
  }
  const audioLength = (b[at] << 8) | b[at + 1];
  at += 2;
  if (at + total + audioLength !== b.length) return null;
  return { sps, pps, frames: sizes.map(take), audio: take(audioLength) };
}
