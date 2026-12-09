import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hintAt, wayOut } from '../src/lib/hints.ts';

const idle = { received: false, visible: false };
test('nothing received: a hint after a second, gone after five, back after fourteen', () => {
  assert.equal(hintAt(idle, 0, 500), null);
  assert.equal(hintAt(idle, 0, 2000), 'stream');
  assert.equal(hintAt(idle, 0, 6000), null);
  assert.equal(hintAt(idle, 0, 15_000), 'stream');
  assert.equal(hintAt(idle, 0, 19_000), null);
});

test('something received: the stream hint never comes back', () => {
  for (const t of [2000, 15_000, 28_000]) assert.notEqual(hintAt({ received: true, visible: false }, 0, t), 'stream');
});

test('code lost: one hint for each loss, none while the code is in view', () => {
  const lost = { received: true, visible: false };
  assert.equal(hintAt(lost, 1000, 1500), null);
  assert.equal(hintAt(lost, 1000, 3000), 'back');
  assert.equal(hintAt(lost, 1000, 7000), null);
  assert.equal(hintAt(lost, 1000, 60_000), null);
  assert.equal(hintAt({ received: true, visible: true }, 1000, 3000), null);
});

test('the way a code left: towards where it was last seen, none from the middle', () => {
  const at = (x: number, y: number) => [{ x: x - 5, y: y - 5 }, { x: x + 5, y: y - 5 }, { x: x + 5, y: y + 5 }, { x: x - 5, y: y + 5 }] as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  assert.equal(wayOut(at(20, 400), 400, 800), Math.PI); // left edge
  assert.equal(wayOut(at(380, 400), 400, 800), 0); // right edge
  assert.equal(wayOut(at(200, 780), 400, 800), Math.PI / 2); // bottom: y grows downwards
  assert.ok((wayOut(at(380, 20), 400, 800) as number) < 0); // top right, upwards
  assert.equal(wayOut(at(210, 410), 400, 800), null); // vanished in the middle
  assert.equal(wayOut(null, 400, 800), null);
});
