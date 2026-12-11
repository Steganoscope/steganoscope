import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waveShape } from '../src/lib/wavecolumns.ts';

const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);

test('each piece that has come fills the columns of its own part of the wave', () => {
  // 4 pieces of 1,024 ms over 4,096 ms and 48 columns: 12 columns each
  const s = waveShape([true, true, false, true], 48, 4096, 1024, [], []);
  assert.deepEqual(s.columns, [...range(0, 24), ...range(36, 48)]);
  assert.deepEqual(s.dots, []);
});

test('the last piece reaches the last column, whatever the rounding', () => {
  const s = waveShape([false, false, true], 48, 3000, 1024, [], []);
  assert.equal(s.columns.at(-1), 47);
  assert.ok(s.columns[0] >= 32);
});

test('a missing second between seconds that have come is a dot on the column in the middle of it', () => {
  const s = waveShape([true, true, false, true], 48, 4096, 1024, [2], []);
  assert.deepEqual(s.dots, [30]);
  assert.deepEqual(waveShape([true, true, false, true], 48, 4096, 1024, [2, 2], []).dots, [30], 'once');
});

test('a column is as clear as the second it belongs to, and fully clear where nothing is said', () => {
  const s = waveShape([true, true], 48, 2048, 1024, [], [0.3]);
  assert.equal(s.clear[0], 0.3);
  assert.equal(s.clear[30], 1);
});

test('with no length or no piece length, a piece is a column', () => {
  assert.deepEqual(waveShape([true, false, true], 3, 0, 0, [], []).columns, [0, 2]);
  assert.deepEqual(waveShape([true, false, true], 3, 4096, 0, [], []).columns, [0, 2]);
});

test('nothing arrived, nothing to draw', () => {
  const s = waveShape([false, false], 48, 2048, 1024, [], []);
  assert.deepEqual(s, { columns: [], clear: [], dots: [] });
});
