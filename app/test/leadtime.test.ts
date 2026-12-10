import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEAVY_SECONDS, approx, heavy, seconds } from '../src/lib/leadtime.ts';

test('the time grows with the size and shrinks with a faster or denser broadcast', () => {
  assert.equal(seconds(0, 8, 840), 0);
  const base = seconds(100_000, 8, 840);
  assert.ok(base > 0);
  assert.ok(Math.abs(seconds(200_000, 8, 840) - 2 * base) < 1e-9);
  assert.ok(seconds(100_000, 15, 840) < base);
  assert.ok(seconds(100_000, 8, 2830) < base);
});

test('a broadcast is heavy only when it takes longer than two minutes', () => {
  assert.equal(HEAVY_SECONDS, 120);
  assert.equal(heavy(100_000, 8, 840), false);
  assert.equal(heavy(4 * 1024 * 1024, 8, 840), true);
  // The same photo is not heavy at the fastest, densest setting, but is at the slowest.
  assert.equal(heavy(1_000_000, 15, 2830), false);
  assert.equal(heavy(1_000_000, 4, 250), true);
});

test('the limit is the edge: a size that takes exactly two minutes is not heavy, a byte more is', () => {
  const rate = seconds(1_000_000, 8, 840) / 1_000_000; // seconds per byte
  const edge = Math.floor(HEAVY_SECONDS / rate);
  assert.equal(heavy(edge, 8, 840), false);
  assert.equal(heavy(edge + 1000, 8, 840), true);
});

test('nonsense settings never give a time that hides a heavy broadcast', () => {
  assert.equal(heavy(1_000_000, 0, 840), true);
  assert.equal(heavy(1_000_000, 8, 0), true);
  assert.equal(seconds(1000, 0, 840), Infinity);
});

test('the estimate is said in whole minutes, then in hours', () => {
  assert.equal(approx(300), '5 min');
  assert.equal(approx(125), '2 min');
  assert.equal(approx(20), '1 min');
  assert.equal(approx(100 * 60), '100 min');
  assert.equal(approx(2 * 3600), '2 h');
  assert.equal(approx(5.4 * 3600), '5 h');
});
