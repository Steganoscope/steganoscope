import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Arrivals, HOLE_MS, MARGIN, MAX_HOLE, ahead, enough, pastHole } from '../src/lib/buffering.ts';

const parts = (here: number[], n = 10) => Array.from({ length: n }, (_, i) => (here.includes(i) ? new Uint8Array(1) : undefined));

test('ahead counts the pieces in a row from a place, round the end', () => {
  assert.equal(ahead(parts([3, 4, 5]), 3), 3);
  assert.equal(ahead(parts([3, 4, 5]), 4), 2);
  assert.equal(ahead(parts([3, 4, 5]), 6), 0);
  assert.equal(ahead(parts([8, 9, 0, 1]), 8), 4, 'round the end');
  assert.equal(ahead(parts([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 5), 10, 'all of it, once round');
  assert.equal(ahead(parts([]), 0), 0);
});

test('arrivals are timed as the pieces show up, and the rate is over the last few seconds', () => {
  const a = new Arrivals();
  a.note(parts([]), 0);
  assert.equal(a.rate(1000), 0, 'nothing has come');
  a.note(parts([2]), 1000);
  a.note(parts([2, 3]), 2000);
  a.note(parts([2, 3, 4, 5]), 3000);
  // four pieces in the three seconds since the first: a piece every 0.75 s
  assert.ok(Math.abs(a.rate(3000) - 4 / 3) < 1e-9);
  assert.equal(a.rate(60_000), 0, 'long ago is not now');
  a.note(parts([2, 3, 4, 5]), 3500);
  assert.equal(a.count, 4, 'a piece is counted once');
});

test('when the pieces arrive faster than they play, one piece is enough to start; when slower, a lead is built first', () => {
  const ms = 1000, n = 10;
  // Arriving at two a second: a margin of one piece ahead is enough.
  assert.equal(enough(parts([4]), 4, n, 2, ms), false, 'a piece and the margin');
  assert.equal(enough(parts([4, 5]), 4, n, 2, ms), true);
  // Arriving at half the speed of play: a lead of half of what is left must be built, plus the margin.
  assert.equal(enough(parts([4, 5, 6, 7, 8]), 4, n, 0.5, ms), false);
  assert.equal(enough(parts([4, 5, 6, 7, 8, 9]), 4, n, 0.5, ms), true, 'half of ten, and the margin');
  // Nothing known about the speed yet: only the margin.
  assert.equal(enough(parts([4, 5]), 4, n, 0, ms), false, 'no rate seen: wait for everything that is left');
});

test('with everything in hand it starts at once, and the last pieces need no margin', () => {
  assert.equal(enough(parts([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 7, 10, 0, 1000), true);
  assert.equal(enough(parts([8, 9]), 8, 2, 0, 1000), true, 'two left and both here');
  assert.equal(enough(parts([8]), 8, 2, 0, 1000), false);
});

test('the margin is one piece', () => {
  assert.equal(MARGIN, 1);
});

test('a short hole is waited for a moment, then left out; a long one is waited for', () => {
  assert.equal(pastHole(parts([3, 5]), 3, HOLE_MS - 1), null, 'not yet: the piece may still come');
  assert.equal(pastHole(parts([3, 5]), 3, HOLE_MS), 5, 'one second missing: play on from the next that is here');
  assert.equal(pastHole(parts([3, 6]), 3, HOLE_MS), 6, 'two missing');
  assert.equal(pastHole(parts([3, 4]), 3, HOLE_MS), 4, 'nothing missing: the next piece');
  assert.equal(pastHole(parts([3, 3 + MAX_HOLE + 1]), 3, HOLE_MS), 3 + MAX_HOLE + 1, 'as many as the most that is left out');
  assert.equal(pastHole(parts([3, 3 + MAX_HOLE + 2]), 3, HOLE_MS), null, 'a longer hole is never left out');
  assert.equal(pastHole(parts([3]), 3, 60_000), null, 'nothing beyond it has come');
  assert.equal(pastHole(parts([8, 0]), 8, HOLE_MS), 0, 'round the end');
});
