// The three levels sound and video are offered at, before they are broadcast, as photos are (levels.ts). No React Native
// imports, so it is tested in Node (test/qualities.test.ts). The middle level is what each was always sent as.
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
