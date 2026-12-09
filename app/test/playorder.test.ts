import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPiece } from '../src/lib/playorder.ts';
import type { Item } from '../src/lib/receive.ts';

// Ten pieces, of which `here` have arrived; `first` and `latest` as they came.
const item = (here: number[], first = here[0], latest = here[here.length - 1]) =>
  ({ parts: Array.from({ length: 10 }, (_, i) => (here.includes(i) ? new Uint8Array(1) : undefined)), first, latest }) as Item;

test('someone joining late starts where the broadcast is, then hears the beginning', () => {
  assert.equal(nextPiece(null, item([6])), 6);
  assert.equal(nextPiece(6, item([6, 7])), 7);
  assert.equal(nextPiece(9, item([6, 7, 8, 9, 0])), 0);
});

test('it waits for a piece that is still to come', () => {
  assert.equal(nextPiece(2, item([0, 1, 2])), null);
  assert.equal(nextPiece(9, item([6, 7, 8, 9])), null, 'the beginning comes next');
});

test('it carries on past a piece the sender has gone beyond', () => {
  assert.equal(nextPiece(2, item([0, 1, 2, 6, 7])), 6);
  assert.equal(nextPiece(9, item([2, 3, 6, 7, 8, 9], 6, 3)), 2);
});

test('once all of it is here, it goes round', () => {
  const all = item([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(nextPiece(4, all), 5);
  assert.equal(nextPiece(9, all), 0);
});
