import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crestPixels, padlockCells, CREST_W, CREST_H, PALETTE } from '../src/lib/crest.ts';
import { creatureOf } from '../src/lib/creature.ts';

const key = (n: number) => Uint8Array.from({ length: 33 }, (_, i) => (n * 31 + i * 7 + (i === 0 ? 2 : 0)) & 255);
const at = (px: { x: number; y: number; colour: string }[]) => {
  const m = new Map<string, string>();
  for (const p of px) m.set(`${p.x},${p.y}`, p.colour); // a later pixel paints over an earlier one
  return m;
};

const marks = (greeted: boolean, signed: boolean, known: boolean) => ({ greeted, signed, known });
const ALL = marks(true, true, true), NONE = marks(false, false, false);

test('the shield is a 20 by 24 grid and every pixel is on it', () => {
  for (const m of [ALL, NONE, marks(false, true, false), marks(true, true, false)]) {
    const px = crestPixels(m, creatureOf(key(1)));
    assert.equal(CREST_W, 20);
    assert.equal(CREST_H, 24);
    assert.ok(px.length > 100);
    for (const p of px) assert.ok(p.x >= 0 && p.x < CREST_W && p.y >= 0 && p.y < CREST_H, `${p.x},${p.y}`);
  }
});

test('each mark answers its own question: the creature for a greeting, the padlock for a signature, the tick for a saved sender', () => {
  const c = creatureOf(key(2)), paint = (m: ReturnType<typeof marks>) => at(crestPixels(m, c));
  const [ex, ey] = c.eyes[0];
  assert.equal(paint(marks(true, true, false)).get(`${ex + 6},${ey + 2}`), '#FFFFFF');
  assert.equal(paint(marks(false, true, false)).get(`${ex + 6},${ey + 2}`), PALETTE.ghost);
  assert.equal(paint(marks(false, true, false)).get('7,12'), PALETTE.lock, 'a closed padlock');
  assert.notEqual(paint(marks(false, false, false)).get('7,12'), PALETTE.lock);
  assert.notEqual(paint(marks(false, false, false)).get('6,12'), PALETTE.lock);
  assert.equal(paint(marks(false, true, true)).get('16,13'), PALETTE.tick, 'a tick');
  assert.equal(paint(marks(false, true, false)).get('13,13'), PALETTE.question, 'a question mark');
  assert.notEqual(paint(marks(false, true, true)).get('13,13'), PALETTE.question);
  assert.notEqual(paint(marks(false, true, false)).get('16,13'), PALETTE.tick);
  // the three do not depend on each other
  assert.equal(paint(marks(true, true, true)).get(`${ex + 6},${ey + 2}`), '#FFFFFF');
  assert.equal(paint(marks(true, true, false)).get('16,13'), paint(marks(false, true, false)).get('16,13'));
  assert.equal(paint(marks(false, true, true)).get(`${ex + 6},${ey + 2}`), PALETTE.ghost);
});

test('a phone with no key has not greeted and is not known, whatever else is said', () => {
  const c = creatureOf(key(2));
  assert.deepEqual(crestPixels(marks(true, false, true), c), crestPixels(NONE, c));
});

test('the body is always dark, and the edge is blue only when all three are yes', () => {
  const c = creatureOf(key(2)), edge = (m: ReturnType<typeof marks>) => crestPixels(m, c).filter(p => p.colour === PALETTE.shieldedge).length;
  for (const m of [ALL, NONE, marks(false, true, true)]) assert.ok(crestPixels(m, c).some(p => p.colour === PALETTE.shieldfill));
  assert.ok(edge(ALL) > 40);
  for (const m of [NONE, marks(true, true, false), marks(false, true, true), marks(true, false, false)]) assert.equal(edge(m), 0);
});

test('the ghost of an unknown creature has the shape of the creature and none of its colour', () => {
  const c = creatureOf(key(2)), px = crestPixels(marks(false, true, false), c);
  assert.ok(px.some(p => p.colour === PALETTE.ghost));
  assert.ok(!px.some(p => p.colour === c.colour));
});

test('the same marks and key always give the same shield, and another creature gives another', () => {
  assert.deepEqual(crestPixels(ALL, creatureOf(key(3))), crestPixels(ALL, creatureOf(key(3))));
  let different = 0;
  for (let i = 1; i < 20; i++) if (JSON.stringify(crestPixels(ALL, creatureOf(key(i)))) !== JSON.stringify(crestPixels(ALL, creatureOf(key(i + 100))))) different++;
  assert.ok(different >= 18);
});

test('the open padlock differs from the closed one: its shackle is swung out to the side, and both are painted on the shield', () => {
  const closed = padlockCells(true), open = padlockCells(false);
  assert.notDeepEqual(closed.map(c => c.join()).sort(), open.map(c => c.join()).sort());
  assert.ok(Math.min(...open.map(c => c[0])) < Math.min(...closed.map(c => c[0])), 'the open shackle reaches further left');
  const c = creatureOf(key(4));
  for (const [m, cells, colour] of [[marks(false, true, false), closed, PALETTE.lock], [NONE, open, PALETTE.lockNew]] as const) {
    const painted = at(crestPixels(m, c));
    for (const [x, y] of cells) assert.equal(painted.get(`${x},${y}`), colour, `${x},${y}`);
  }
});
