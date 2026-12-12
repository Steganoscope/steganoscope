import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPiece } from '../src/lib/playorder.ts';
import type { Item } from '../src/lib/receive.ts';

// Ten pieces, of which `here` have arrived; `first` and `latest` as they came.
const item = (here: number[], first = here[0], latest = here[here.length - 1]) =>
  ({ parts: Array.from({ length: 10 }, (_, i) => (here.includes(i) ? new Uint8Array(1) : undefined)), first, latest }) as Item;

test('it starts at once, from the first piece to arrive, and goes on from there', () => {
  assert.equal(nextPiece(null, item([6])), 6);
  assert.equal(nextPiece(null, item([6, 7, 0], 6)), 6);
  assert.equal(nextPiece(null, item([3, 4, 5], 9, 5)), 3, 'counting on from where it joined');
  assert.equal(nextPiece(null, item([2, 7], 5)), 7, 'the first one that is here, after where it joined');
  assert.equal(nextPiece(null, item([])), null);
});

test('it plays in order and waits for a piece that is still to come', () => {
  assert.equal(nextPiece(0, item([0, 1])), 1);
  assert.equal(nextPiece(2, item([0, 1, 2])), null);
  assert.equal(nextPiece(2, item([0, 1, 2, 6, 7])), null, 'it does not skip a missing piece');
  assert.equal(nextPiece(9, item([6, 7, 8, 9])), null, 'the beginning comes next, and is waited for');
  assert.equal(nextPiece(9, item([0, 6, 9])), 0);
});

test('a piece that is missing is never skipped, even when later ones are here', () => {
  const some = item([0, 1, 2, 6, 7]);
  assert.equal(nextPiece(2, some), null);
  assert.equal(nextPiece(3, some), null, 'nothing is passed over');
  assert.equal(nextPiece(2, item([0, 1, 2, 3, 6, 7])), 3, 'it goes on as soon as the missing piece is here');
});

test('once all of it is here, it goes round', () => {
  const all = item([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(nextPiece(4, all), 5);
  assert.equal(nextPiece(9, all), 0);
});

test('a drag lands on the nearest piece that has arrived', async () => {
  const { nearestReady } = await import('../src/lib/playorder.ts');
  const parts = item([1, 2, 5]).parts;
  assert.equal(nearestReady(parts, 2), 2);
  assert.equal(nearestReady(parts, 3), 2, 'the earlier one on a tie');
  assert.equal(nearestReady(parts, 4), 5);
  assert.equal(nearestReady(parts, 9), 5);
  assert.equal(nearestReady(item([]).parts, 3), null);
});
