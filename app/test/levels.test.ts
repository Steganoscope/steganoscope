import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offer, seconds } from '../src/lib/levels.ts';

test('time is size over the useful rate, at least a second', () => {
  assert.equal(seconds(110_000), 20);
  assert.equal(seconds(55_000), 10);
  assert.equal(seconds(100), 1);
});

test('all three versions are offered when they differ, starting on the middle one', () => {
  assert.deepEqual(offer([48_000, 103_000, 182_000], 4e6), { keep: [0, 1, 2], start: 1 });
});

test('a version that looks the same, or is too large, is left out', () => {
  assert.deepEqual(offer([5_000, 5_400, 5_600], 4e6), { keep: [0], start: 0 });
  assert.deepEqual(offer([48_000, 103_000, 5_000_000], 4e6), { keep: [0, 1], start: 1 });
  assert.deepEqual(offer([48_000, 50_000, 182_000], 4e6), { keep: [0, 2], start: 1 });
  assert.deepEqual(offer([], 4e6).keep, []);
});
