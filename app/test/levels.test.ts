import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offer } from '../src/lib/levels.ts';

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
