import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandOf, shapesOf, speakerOf } from '../src/lib/says.ts';
import type { Roster } from '../src/lib/greeters.ts';

const roster = (...prints: number[][]): Roster => ({
  own: null,
  greeters: prints.map((p, i) => ({ id: `g${i}`, print: Uint8Array.from(p), first: i, last: i, heard: 1, level: -40 })),
});

test('the creature that speaks is the one phone whose fingerprint starts with the nickname', () => {
  const r = roster([1, 2, 3, 4, 5, 6, 7, 8], [9, 9, 3, 4, 5, 6, 7, 8]);
  assert.equal(speakerOf(r, Uint8Array.of(9, 9)), 'g1');
  assert.equal(speakerOf(r, Uint8Array.of(1, 2)), 'g0');
});

test('no creature speaks for a nickname nobody has, two phones share, or an empty one', () => {
  const r = roster([1, 2, 3, 4], [1, 2, 9, 9]);
  assert.equal(speakerOf(r, Uint8Array.of(7, 7)), null);
  assert.equal(speakerOf(r, Uint8Array.of(1, 2)), null);
  assert.equal(speakerOf(r, new Uint8Array(0)), null);
  assert.equal(speakerOf(r, null), null);
});

test('each thing a reader says has its icon: slower, less dense, missed, began at, has it all, and a greyed faster that also stands for denser', () => {
  assert.deepEqual(commandOf('slower'), { art: 'slower', grey: false });
  assert.deepEqual(commandOf('lessDense'), { art: 'lessDense', grey: false });
  assert.deepEqual(commandOf('missed'), { art: 'missed', grey: false });
  assert.deepEqual(commandOf('began'), { art: 'began', grey: false });
  assert.deepEqual(commandOf('allReceived'), { art: 'done', grey: false });
  assert.deepEqual(commandOf('faster'), { art: 'faster', grey: true });
  assert.deepEqual(commandOf('moreDense'), { art: 'faster', grey: true });
});

test('what has no icon is not shown', () => {
  assert.equal(commandOf('word'), null);
  assert.equal(commandOf(''), null);
});

test('"missed" is a hole with an amber question mark, so that it is not mistaken for "slower", which has the down arrow', () => {
  assert.deepEqual(shapesOf('missed'), [{ icon: 'hole' }, { icon: 'question', arrow: true }]);
  const withDown = (['slower', 'lessDense', 'faster', 'missed', 'began', 'done'] as const).filter(a => shapesOf(a).some(s => s.icon === 'down'));
  assert.deepEqual(withDown, ['slower']);
});

test('the other pictures keep their shapes', () => {
  assert.deepEqual(shapesOf('slower'), [{ icon: 'gauge' }, { icon: 'down', arrow: true }]);
  assert.deepEqual(shapesOf('faster'), [{ icon: 'gauge' }, { icon: 'up', arrow: true }]);
  assert.deepEqual(shapesOf('lessDense'), [{ icon: 'gridMany' }, { icon: 'right', arrow: true }, { icon: 'gridFew' }]);
  assert.deepEqual(shapesOf('began'), [{ icon: 'begin' }]);
  assert.deepEqual(shapesOf('done'), [{ icon: 'done' }]);
});
