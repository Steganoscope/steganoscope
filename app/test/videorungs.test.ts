import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelsOfVideo, parseVideo, videoMs } from '../src/lib/videorungs.ts';
import { soundClarity, soundHoles, soundSchedule, soundView } from '../src/lib/soundrungs.ts';
import type { Item } from '../src/lib/receive.ts';

const item = (levels: string, segments: number, have: number[], first = 0): Item => {
  const parts = new Array<Uint8Array | undefined>(segments).fill(undefined);
  for (const i of have) parts[i] = new Uint8Array([i + 1]);
  return { id: 'x', header: { name: 'v.mp4', mime: 'video/mp4', segments, width: 96, height: 72, levels, wave: new Uint8Array(), content: new Uint8Array() }, parts, got: have.length, first, latest: have.at(-1) ?? 0 };
};

test('the rungs go in the header as size and frames in a group and are read back', () => {
  const one = [{ width: 96, height: 72, frames: 6 }], two = [...one, { width: 160, height: 120, frames: 8 }];
  assert.equal(levelsOfVideo(one), 'video:96x72x6');
  assert.equal(levelsOfVideo(two), 'video:96x72x6,160x120x8');
  assert.deepEqual(parseVideo('video:96x72x6', 10), { rungs: one, count: 10 });
  assert.deepEqual(parseVideo('video:96x72x6,160x120x8', 20), { rungs: two, count: 10 });
});

test('anything else is refused', () => {
  for (const bad of ['', '-', 'kbps:8', 'video:', 'video:96x72', 'video:0x72x6', 'video:96x0x6', 'video:96x72x0', 'video:96x72x31', 'video:641x72x6',
    'video:96x72x6,', 'video:160x120x8,96x72x6', 'video:96x72x6,96x72x6', 'video:96x72x6,160x120x8,240x180x10,320x240x12,480x360x15', 'video:96x72x6x1', 'video:a', 'VIDEO:96x72x6'])
    assert.equal(parseVideo(bad, 10), null, bad);
  assert.equal(parseVideo('video:96x72x6,160x120x8', 7), null, 'the seconds must divide among the rungs');
  assert.equal(parseVideo('video:96x72x6', 0), null);
  assert.equal(parseVideo(`video:${'1x1x1,'.repeat(40)}`, 40), null, 'too long');
});

test('the best rung held is what is seen and heard for each second, as with sound', () => {
  const v = soundView(item('video:96x72x6,160x120x8', 8, [0, 2, 5, 7])); // two rungs of 4 seconds
  assert.equal(v.parts.length, 4);
  assert.deepEqual(v.parts.map(p => p && p[0]), [1, 6, 3, 8], 'seconds 1 and 3 come from the better rung, 0 and 2 from the plainer');
  assert.deepEqual(soundClarity(item('video:96x72x6,160x120x8', 8, [0, 2, 5, 7])), [0, 1, 0, 1]);
  assert.deepEqual(soundClarity(item('video:96x72x6,160x120x8', 8, [0, 5])), [0, 1, undefined, undefined]);
});

test('a clip of one rung is seen as it is and has holes shown', () => {
  const one = item('video:96x72x6', 6, [0, 1, 4, 5]);
  const v = soundView(one);
  assert.equal(v.parts.length, 6);
  assert.equal(v.got, 4);
  assert.deepEqual(soundHoles(one), [2, 3]);
  assert.deepEqual(soundClarity(one), [1, 1, undefined, undefined, 1, 1]);
  assert.deepEqual(soundSchedule(6, 1), [], 'one rung is sent in time order, with no schedule of its own');
});

test('how long a clip plays follows from its groups of 1.024 seconds', () => {
  assert.equal(videoMs('video:96x72x6', 9), 9216);
  assert.equal(videoMs('video:96x72x6,160x120x6', 18), 9216, 'a rung of each, so half the segments are one pass');
  assert.equal(videoMs('', 9), 0);
  assert.equal(videoMs('kbps:8,16,32', 9), 0);
  assert.equal(videoMs('video:96x72x6,160x120x6', 17), 0, 'segments that do not divide are no clip');
});
