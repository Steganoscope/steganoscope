import { test } from 'node:test';
import assert from 'node:assert/strict';
import { iconSize, offer } from '../src/lib/levels.ts';

test('all three versions are offered when they differ, starting on the middle one', () => {
  assert.deepEqual(offer([48_000, 103_000, 182_000]), { keep: [0, 1, 2], start: 1 });
});

test('a version that looks the same is left out, however large', () => {
  assert.deepEqual(offer([5_000, 5_400, 5_600]), { keep: [0], start: 0 });
  assert.deepEqual(offer([48_000, 103_000, 5_000_000]), { keep: [0, 1, 2], start: 1 });
  assert.deepEqual(offer([6_000_000, 6_100_000, 9_000_000]), { keep: [0, 2], start: 1 });
  assert.deepEqual(offer([48_000, 50_000, 182_000]), { keep: [0, 2], start: 1 });
  assert.deepEqual(offer([]).keep, []);
});

test('the icon on a button grows with the size it stands for, and stays within the button', () => {
  const sizes = [0, 1, 2].map(iconSize);
  assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2]);
  assert.ok(sizes[0] >= 20 && sizes[2] <= 44);
  assert.equal(iconSize(-1), sizes[0]);
  assert.equal(iconSize(7), sizes[2]);
});
