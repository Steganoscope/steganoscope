import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CELL, MAX_COLUMNS, MAX_ROWS, csv, delimiterOf } from '../src/lib/csv.ts';

test('a table is read into rows of cells', () => {
  assert.deepEqual(csv('a,b\n1,2\n3,4').rows, [['a', 'b'], ['1', '2'], ['3', '4']]);
  assert.deepEqual(csv('a;b\r\n1;2\r\n').rows, [['a', 'b'], ['1', '2']], 'the other delimiter, the other line end, no empty last row');
  assert.deepEqual(csv('a\tb\n1\t2').rows, [['a', 'b'], ['1', '2']]);
  assert.deepEqual(csv('"a,1","b ""q"""\n"x\ny",z').rows, [['a,1', 'b "q"'], ['x\ny', 'z']], 'quotes hold commas, quotes and line ends');
  assert.deepEqual(csv('a,,c\n,,').rows, [['a', '', 'c'], ['', '', '']]);
  assert.deepEqual(csv('"unterminated,1\n2').rows, [['unterminated,1\n2']]);
  assert.deepEqual(csv('').rows, []);
});

test('the delimiter is the one that splits every row the same', () => {
  assert.equal(delimiterOf('a,b\n1,2'), ',');
  assert.equal(delimiterOf('a;b\n1;2'), ';');
  assert.equal(delimiterOf('a\tb\n1\t2'), '\t');
  assert.equal(delimiterOf('a,b\n1,2,3'), null, 'uneven rows');
  assert.equal(delimiterOf('one line, only'), null, 'one row is not a table');
  assert.equal(delimiterOf('a\nb\nc'), null, 'one column is not a table');
  assert.equal(delimiterOf('"a,b"\n"c,d"'), null, 'commas inside quotes do not split');
});

test('a table is cut at fixed sizes, and says so', () => {
  const big = csv(Array.from({ length: MAX_ROWS + 50 }, () => 'a,b').join('\n'));
  assert.equal(big.rows.length, MAX_ROWS);
  assert.equal(big.cut, true);
  const wide = csv(Array.from({ length: MAX_COLUMNS + 20 }, (_, i) => i).join(',') + '\n1,2');
  assert.equal(wide.rows[0].length, MAX_COLUMNS);
  assert.equal(wide.cut, true);
  const long = csv('a,' + 'x'.repeat(MAX_CELL * 3) + '\n1,2');
  assert.equal(long.rows[0][1].length, MAX_CELL);
  assert.equal(long.cut, true);
  assert.equal(csv('a,b\n1,2').cut, false);
  const t = Date.now();
  csv('"'.repeat(2_000_000));
  csv('a,'.repeat(1_000_000));
  csv('\n'.repeat(2_000_000));
  assert.ok(Date.now() - t < 3000, 'linear work: ' + (Date.now() - t) + ' ms');
});
