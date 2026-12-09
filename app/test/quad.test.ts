import { test } from 'node:test';
import assert from 'node:assert/strict';
import { between, homography, locate, toQuad, type Point, type Quad } from '../src/lib/quad.ts';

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

test('a touch on the screen is found again on the code: the corners, the middle, and a round trip', () => {
  const flat: Quad = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 300 }, { x: 100, y: 300 }];
  const mid = locate(flat, { x: 200, y: 200 }, 1000)!;
  assert.ok(Math.abs(mid.x - 500) < 1e-6 && Math.abs(mid.y - 500) < 1e-6);
  const leaning: Quad = [{ x: 120, y: 100 }, { x: 280, y: 100 }, { x: 320, y: 300 }, { x: 80, y: 300 }];
  const corner = locate(leaning, { x: 320, y: 300 }, 1000)!;
  assert.ok(Math.abs(corner.x - 1000) < 1e-6 && Math.abs(corner.y - 1000) < 1e-6);
  // The middle of the code is where the diagonals cross, which is not the middle of the outline.
  const centre = locate(leaning, { x: 200, y: 180 }, 1000)!;
  assert.ok(Math.abs(centre.x - 500) < 1e-6 && Math.abs(centre.y - 500) < 1e-6);
  const code = { x: 730, y: 220 }, there = at(homography(1000, leaning), code.x, code.y);
  const back = locate(leaning, there, 1000)!;
  assert.ok(Math.abs(back.x - code.x) < 1e-6 && Math.abs(back.y - code.y) < 1e-6);
});
