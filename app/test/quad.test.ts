import { test } from 'node:test';
import assert from 'node:assert/strict';
import { between, homography, toQuad, type Point, type Quad } from '../src/lib/quad.ts';

const at = (m: number[], x: number, y: number) => {
  const w = m[6] * x + m[7] * y + m[8];
  return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
};
const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
const tilted: Quad = [{ x: 40, y: 60 }, { x: 260, y: 90 }, { x: 230, y: 300 }, { x: 55, y: 270 }];

test('the corners of the square land on the corners of the code, in perspective', () => {
  const m = homography(1000, tilted);
  [[0, 0], [1000, 0], [1000, 1000], [0, 1000]].forEach(([x, y], i) => assert.ok(near(at(m, x, y), tilted[i]), `corner ${i}`));
  // The middle of the square lands where the diagonals cross.
  const [a, b, c, d] = tilted, t = ((b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x)) / ((c.x - a.x) * (d.y - b.y) - (c.y - a.y) * (d.x - b.x));
  assert.ok(near(at(m, 500, 500), { x: a.x + t * (c.x - a.x), y: a.y + t * (c.y - a.y) }));
});

test('both platforms give the same quad', () => {
  const [a, b, c, d] = tilted;
  assert.deepEqual(toQuad([a, b, c, d]), tilted);
  assert.deepEqual(toQuad([a, d, c, b]), tilted);
  assert.equal(toQuad([]), null);
  assert.equal(toQuad([a, a, a, a]), null);
  assert.equal(toQuad(undefined), null);
});

test('part of the way', () => {
  assert.deepEqual(between(tilted, tilted, 0.3), tilted);
  assert.equal(between(tilted, tilted.map(p => ({ x: p.x + 10, y: p.y })) as Quad, 0.5)[0].x, 45);
});
