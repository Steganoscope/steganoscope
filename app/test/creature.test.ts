import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creatureOf, CREATURE_SIZE, COLOURS } from '../src/lib/creature.ts';

// 33 bytes that differ for every n (n is spread over two of them).
const key = (n: number) => Uint8Array.from({ length: 33 }, (_, i) => (i === 1 ? n & 255 : i === 2 ? n >> 8 : i * 7 + (i ? 0 : 2)) & 255);

test('the same key always gives the same creature', () => {
  assert.deepEqual(creatureOf(key(1)), creatureOf(key(1)));
  assert.deepEqual(creatureOf(key(1)), creatureOf(Uint8Array.from(key(1))));
});

test('a creature is left-right symmetric, inside its square, with its eyes in its body and a colour from the set', () => {
  for (let n = 0; n < 300; n++) {
    const c = creatureOf(key(n)), cells = new Set(c.cells.map(([x, y]) => `${x},${y}`));
    assert.ok(c.cells.length >= 12, 'something to look at');
    for (const [x, y] of c.cells) {
      assert.ok(x >= 0 && x < CREATURE_SIZE && y >= 0 && y < CREATURE_SIZE);
      assert.ok(cells.has(`${CREATURE_SIZE - 1 - x},${y}`), `mirror of ${x},${y}`);
    }
    assert.equal(c.eyes.length, 2);
    for (const [x, y] of c.eyes) assert.ok(cells.has(`${x},${y}`));
    assert.ok(COLOURS.includes(c.colour));
    assert.equal(new Set(c.cells.map(([x, y]) => `${x},${y}`)).size, c.cells.length, 'no cell twice');
  }
});

test('different keys give mostly different creatures', () => {
  const looks = new Set<string>();
  for (let n = 0; n < 300; n++) {
    const c = creatureOf(key(n));
    looks.add(c.colour + c.cells.map(([x, y]) => `${x}${y}`).join('') + c.eyes.join(';'));
  }
  assert.ok(looks.size >= 280, `${looks.size} of 300 differ`);
});

test('a change of one byte anywhere in the key changes the creature', () => {
  const base = creatureOf(key(5)), same = JSON.stringify(base);
  let different = 0;
  for (let i = 0; i < 33; i++) {
    const k = key(5);
    k[i] ^= 1;
    if (JSON.stringify(creatureOf(k)) !== same) different++;
  }
  assert.ok(different >= 31, `${different} of 33 positions matter`);
});

test('any key, even an empty or a very long one, gives a creature and does not throw', () => {
  assert.ok(creatureOf(new Uint8Array(0)).cells.length > 0);
  assert.ok(creatureOf(new Uint8Array(100000).fill(9)).cells.length > 0);
});

test('the creature drawn for a sender on a code is the one its greeting makes in the row', async () => {
  const { creatureOfKey } = await import('../src/lib/creature.ts');
  const { fingerprintOf } = await import('../src/lib/fingerprint.ts');
  for (let n = 1; n < 20; n++) {
    const k = Uint8Array.from({ length: 33 }, (_, i) => (n * 29 + i * 11 + (i === 0 ? 2 : 0)) & 255);
    assert.deepEqual(creatureOfKey(k), creatureOf(fingerprintOf(k)), `${n}`);
  }
});
