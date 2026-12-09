import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pacing } from '../src/lib/pacing.ts';

test('a second of drawing is summed up: when each code was drawn, the longest gap, the late ones, the slowest to make', () => {
  const p = new Pacing();
  [0, 67, 133, 400, 467].forEach((t, i) => p.step(1000 + t, i === 3 ? 9 : 2));
  assert.deepEqual(p.flush(66.7), { count: 5, first: 1000, offsets: '0 67 133 400 467', longest: 267, late: 1, slowest: 9 });
});

test('the gap between the last code of one second and the first of the next counts, and a quiet second is empty', () => {
  const p = new Pacing();
  p.step(1000, 2);
  p.flush(66.7);
  p.step(1300, 3);
  p.step(1367, 2);
  assert.deepEqual(p.flush(66.7), { count: 2, first: 1300, offsets: '0 67', longest: 300, late: 1, slowest: 3 });
  assert.deepEqual(p.flush(66.7), { count: 0, first: 0, offsets: '', longest: 0, late: 0, slowest: 0 });
});

test('a code is late when it comes more than half a slot after it was due, whatever the speed', () => {
  const p = new Pacing();
  [0, 100, 200, 301].forEach(t => p.step(t, 1));
  assert.equal(p.flush(100).late, 0);
  p.step(452, 1);
  assert.equal(p.flush(100).late, 1);
});
