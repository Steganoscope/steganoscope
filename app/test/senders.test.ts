import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOST, forget, knows, parse, remember, serialize } from '../src/lib/senders.ts';

const key = (n: number) => Uint8Array.from({ length: 33 }, (_, i) => (n * 31 + i * 7 + (i === 0 ? 2 : 0) + (i === 1 ? n >> 8 : 0) * 5) & 255);

test('a sender whose content was saved is known afterwards, and others are not', () => {
  let list = remember([], key(1));
  assert.equal(knows(list, key(1)), true);
  assert.equal(knows(list, key(2)), false);
  list = remember(list, key(2));
  assert.equal(knows(list, key(1)) && knows(list, key(2)), true);
});

test('a key that is not the size a phone makes is neither remembered nor known', () => {
  let list: string[] = [];
  for (const n of [0, 1, 32, 34, 65]) list = remember(list, new Uint8Array(n).fill(5));
  assert.deepEqual(list, []);
  assert.equal(knows(remember([], key(1)), new Uint8Array(5)), false);
});

test('saving again from the same phone keeps one entry, and makes it the newest', () => {
  let list = remember(remember(remember([], key(1)), key(2)), key(1));
  assert.equal(list.length, 2);
  for (let i = 10; i < 10 + MOST - 1; i++) list = remember(list, key(i));
  assert.equal(knows(list, key(1)), true, 'the one saved again most recently stays');
  assert.equal(knows(list, key(2)), false, 'the oldest goes');
});

test('no more than the most are kept, the oldest going first', () => {
  let list: string[] = [];
  for (let i = 0; i < MOST + 30; i++) list = remember(list, key(i));
  assert.equal(list.length, MOST);
  assert.equal(knows(list, key(0)), false);
  assert.equal(knows(list, key(29)), false);
  assert.equal(knows(list, key(30)), true);
  assert.equal(knows(list, key(MOST + 29)), true);
});

test('what is written reads back the same', () => {
  let list: string[] = [];
  for (let i = 0; i < 40; i++) list = remember(list, key(i));
  assert.deepEqual(parse(serialize(list)), list);
  assert.deepEqual(parse(serialize([])), []);
});

test('a file that is damaged, odd or enormous gives what can be read of it and no more', () => {
  const good = serialize(remember(remember([], key(1)), key(2)));
  assert.deepEqual(parse(`${good}\nnot a key\n\n12\n${'zz'.repeat(33)}\r\n`), parse(good));
  assert.deepEqual(parse('\u0000\u0001garbage'), []);
  assert.deepEqual(parse(good.replace(/\n/g, '\r\n')), parse(good));
  assert.deepEqual(parse(good + good), parse(good), 'a key twice is one');
  const huge = serialize(Array.from({ length: MOST }, (_, i) => Array.from(key(i), b => b.toString(16).padStart(2, '0')).join(''))) + '\n' + 'a'.repeat(5_000_000);
  assert.equal(parse(huge).length, MOST);
  assert.ok(parse(`${'0'.repeat(10_000_000)}`).length === 0);
});

test('a sender can be forgotten', () => {
  const list = forget(remember(remember([], key(1)), key(2)), key(1));
  assert.equal(knows(list, key(1)), false);
  assert.equal(knows(list, key(2)), true);
  assert.deepEqual(forget(list, new Uint8Array(3)), list);
});
