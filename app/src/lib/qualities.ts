// The three levels sound and video are offered at, before they are broadcast, as photos are (levels.ts). No React Native
// imports, so it is tested in Node (test/qualities.test.ts). The middle level is what each was always sent as.
import type { Parcel } from './engine.ts';
import type { Item } from './receive.ts';
import { MIN_PIECES } from './soundrungs.ts';
import { CLIP_FRAMES, CLIP_KBPS, CLIP_SIDE } from './videoparcel.ts';

// Sound: the rates of the versions made, plainest first. A listener hears the best one that has arrived for each second, so
// the last is how good the sound gets, and every version after the first is more to send.
export const SOUND_LEVELS: number[][] = [[8, 16], [8, 16, 32], [8, 32, 64]];
export const SOUND_START = 1;

// Video: the long side in points, frames in each group of 1.024 seconds, the encoder's target in kbit/s, and the rate of the
// sound sent with each group. The encoder comes out at about twice its target at these sizes.
export type VideoLevel = { side: number; frames: number; kbps: number; sound: number };
export const VIDEO_LEVELS: VideoLevel[] = [
  { side: 64, frames: 5, kbps: 6, sound: 8 },
  { side: CLIP_SIDE, frames: CLIP_FRAMES, kbps: CLIP_KBPS, sound: 8 },
  { side: 160, frames: 8, kbps: 30, sound: 16 },
];
export const VIDEO_START = 1;

// How large the whole is, told from the bytes of its first `seconds` seconds made at the same level. Nothing is claimed when
// there is nothing to go by.
export function extrapolate(sampleBytes: number, sampleSeconds: number, seconds: number): number {
  if (!(sampleBytes > 0) || !(sampleSeconds > 0) || !Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.round(sampleBytes * Math.max(1, seconds / sampleSeconds));
}

// How sharp a level is, from 0 for the plainest to 1 for the sharpest: how its sample is drawn.
export const sharpness = (level: number) => Math.min(2, Math.max(0, Math.round(level))) / 2;

// A sample made ready as if it had all come in: the item the player of received sound and video takes, so that a sample is
// played by the same code, from the plainest version on, and goes round again at its end. It is a copy: it says nothing of
// who sent it, and changing the parcel afterwards does not change it.
export function sampleItem(p: Parcel, id: string): Item {
  const parts = [...p.segments], none = new Uint8Array(0);
  return {
    id, parts, got: parts.length, first: 0, latest: Math.max(0, parts.length - 1), low: 0,
    header: { name: p.name, mime: p.mime, segments: parts.length, width: p.width, height: p.height, levels: p.levels, wave: p.wave, content: p.preview, sender: none, key: none, certificate: none },
  };
}

// How many times the bytes of a sound's best version the whole of it is, all its versions together (a sound of fewer than
// MIN_PIECES pieces is made at its best version only). A sample made at the best version, scaled to the whole, times this.
export function soundShare(rungs: number[], seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < MIN_PIECES * 1.024 || rungs.length < 2) return 1;
  return rungs.reduce((a, b) => a + b, 0) / rungs[rungs.length - 1];
}
