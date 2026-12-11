import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extrapolate, sharpness, SOUND_LEVELS, SOUND_START, VIDEO_LEVELS, VIDEO_START } from '../src/lib/qualities.ts';
import { levelsOfKbps, parseKbps, SAMPLE_RATE } from '../src/lib/soundrungs.ts';
import { CLIP_FRAMES, CLIP_KBPS, CLIP_SIDE } from '../src/lib/videoparcel.ts';
import { levelsOfVideo, parseVideo } from '../src/lib/videorungs.ts';

test('sound is offered at three levels, the middle one what sound was always sent as', () => {
  assert.equal(SOUND_LEVELS.length, 3);
  assert.deepEqual(SOUND_LEVELS[SOUND_START], [8, 16, 32]);
  const tops = SOUND_LEVELS.map(r => r[r.length - 1]);
  assert.deepEqual(tops, [16, 32, 64]);
});

test('every version of every sound level can be made and named in a header', () => {
  for (const rungs of SOUND_LEVELS) {
    assert.ok(rungs.length >= 2 && rungs.length <= 3);
    assert.deepEqual([...rungs].sort((a, b) => a - b), rungs);
    for (const kbps of rungs) {
      const rate = SAMPLE_RATE[kbps];
      assert.ok(rate > 0 && rate % 1000 === 0, `${kbps} kbit/s needs a whole number of kilohertz, so that a piece is 1.024 seconds`);
    }
    assert.deepEqual(parseKbps(levelsOfKbps(rungs), rungs.length * 10), { kbps: rungs, count: 10 });
  }
});

test('video is offered at three sizes, the middle one what a clip was always sent as', () => {
  assert.equal(VIDEO_LEVELS.length, 3);
  const middle = VIDEO_LEVELS[VIDEO_START];
  assert.deepEqual({ side: middle.side, frames: middle.frames, kbps: middle.kbps }, { side: CLIP_SIDE, frames: CLIP_FRAMES, kbps: CLIP_KBPS });
  assert.equal(middle.sound, 8);
  assert.deepEqual(VIDEO_LEVELS.map(l => l.side), [64, 96, 160]);
});

test('each video level has its sound at a rate the encoder takes, and its size is within what the format allows', () => {
  for (const l of VIDEO_LEVELS) {
    assert.ok(SAMPLE_RATE[l.sound] > 0);
    assert.ok(l.frames >= 1 && l.frames <= 30 && l.side >= 16 && l.side <= 640 && l.kbps >= 1);
    const width = l.side, height = Math.round(l.side * 3 / 4);
    assert.deepEqual(parseVideo(levelsOfVideo([{ width, height, frames: l.frames }]), 4)?.rungs.length, 1);
  }
  // larger sizes carry more, in everything
  for (let i = 1; i < 3; i++) {
    assert.ok(VIDEO_LEVELS[i].side > VIDEO_LEVELS[i - 1].side);
    assert.ok(VIDEO_LEVELS[i].frames >= VIDEO_LEVELS[i - 1].frames);
    assert.ok(VIDEO_LEVELS[i].kbps > VIDEO_LEVELS[i - 1].kbps);
    assert.ok(VIDEO_LEVELS[i].sound >= VIDEO_LEVELS[i - 1].sound);
  }
});

test('the size of the whole is told from a short sample of it', () => {
  assert.equal(extrapolate(3000, 3, 30), 30000);
  assert.equal(extrapolate(3000, 3, 3), 3000);
  assert.equal(extrapolate(3000, 3, 2), 3000);   // a clip shorter than the sample is the sample
  assert.equal(extrapolate(0, 3, 30), 0);
  assert.equal(extrapolate(3000, 0, 30), 0);     // no length to go by: nothing is claimed
  assert.equal(extrapolate(3000, 3, Infinity), 0);
});

test('how sharp a level is, for drawing it, rises from 0 to 1', () => {
  assert.deepEqual([0, 1, 2].map(sharpness), [0, 0.5, 1]);
  assert.equal(sharpness(-1), 0);
  assert.equal(sharpness(9), 1);
});
