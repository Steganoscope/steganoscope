// A clip made ready to broadcast: the groups the phone's encoder wrote, each with its second of sound, as the segments of
// one rung (src/lib/videorungs.ts, videogroup.ts). No React Native imports, so it is tested in Node (test/videoparcel.test.ts).
import type { Parcel } from './engine.ts';
import { packGroup } from './videogroup.ts';
import { levelsOfVideo } from './videorungs.ts';

// What the encoder gives back: the picture size it settled on, how long the whole clip is in seconds (0 if it did not say),
// the two parameter sets, and the frames of each group.
export type Encoded = { width: number; height: number; seconds: number; sps: Uint8Array; pps: Uint8Array; groups: Uint8Array[][] };

const refuse = () => new Error('That is not a video this phone can make ready.');

// Bytes as a native module may hand them over: a Uint8Array, a buffer, or a plain array of byte values. Anything else is refused.
export function asBytes(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (Array.isArray(v) && v.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) return Uint8Array.from(v);
  throw refuse();
}

// What the native encoder returned, checked and as bytes. It is not trusted to have the shape it should.
export function asEncoded(raw: unknown): Encoded {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object' || !Number.isInteger(r.width) || !Number.isInteger(r.height) || (r.width as number) < 1 || (r.height as number) < 1 || !Array.isArray(r.groups)) throw refuse();
  const seconds = r.seconds === undefined ? 0 : r.seconds;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) throw refuse();
  return { width: r.width as number, height: r.height as number, seconds, sps: asBytes(r.sps), pps: asBytes(r.pps), groups: r.groups.map(g => { if (!Array.isArray(g)) throw refuse(); return g.map(asBytes); }) };
}

// How long a clip may be, in groups of 1.024 seconds: a little over a minute. The clips sent are tiny, and a longer one
// would take minutes to send.
export const MAX_GROUPS = 64;

// What a clip is made into: the long side in points, the frames in each group and the encoder's target in kbit/s (it comes out at
// about twice that at this size).
export const CLIP_SIDE = 96, CLIP_FRAMES = 6, CLIP_KBPS = 12;

// `audio` is the sound cut in pieces of 1.024 seconds (soundPieces with `aligned`); a clip with less of it is made up with
// silence, and what it has beyond the picture is left out. `wave` is the loudness of that sound, for the strip under the picture;
// a clip without sound has none.
export function videoParcel(name: string, e: Encoded, audio: Uint8Array[], poster: Uint8Array, wave: Uint8Array = new Uint8Array(0)): Parcel {
  if (!e.groups.length) throw new Error('There is no picture in this video.');
  if (e.groups.length > MAX_GROUPS) throw new Error('This video is longer than about a minute.');
  const frames = e.groups[0].length;
  return {
    name: name.replace(/(\.[^.]*)?$/, '.mp4'), mime: 'video/mp4', width: e.width, height: e.height,
    levels: levelsOfVideo([{ width: e.width, height: e.height, frames }]), wave: audio.length ? wave : new Uint8Array(0), preview: poster, order: [],
    segments: e.groups.map((g, i) => packGroup({ sps: e.sps, pps: e.pps, frames: g, audio: audio[i] ?? new Uint8Array(0) })),
  };
}

// The sound of a clip, as `read` gives it. A clip whose sound cannot be read is sent without, and `note` is told why, on one line,
// for the send log: a clip that has none and one whose sound failed to be read would otherwise look the same.
export async function clipSound(read: () => Promise<Uint8Array[]>, note: (reason: string) => void): Promise<Uint8Array[]> {
  try {
    return await read();
  } catch (e) {
    note((e instanceof Error ? e.message : String(e)).replace(/[,\r\n]+/g, '; ').replace(/;\s*$/, ''));
    return [];
  }
}
