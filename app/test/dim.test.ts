import { test } from 'node:test';
import assert from 'node:assert/strict';
import { around, dimOf } from '../src/lib/dim.ts';

test('with the system at full brightness, or not known, nothing is dimmed', () => {
  assert.equal(dimOf(1), 0);
  assert.equal(dimOf(0.97), 0);
  assert.equal(dimOf(undefined), 0);
  assert.equal(dimOf(NaN), 0);
});

test('the dimmer the system, the darker the layer, as the light that remains: 40 % of the light is a third of the way to black', () => {
  assert.ok(Math.abs(dimOf(0.4) - 0.34) < 0.01);
  let last = 0;
  for (const b of [0.9, 0.7, 0.5, 0.3, 0.1]) { const d = dimOf(b); assert.ok(d > last, `${b}`); last = d; }
});

test('even at the dimmest the layer leaves the controls to be seen', () => {
  assert.equal(dimOf(0), 0.85);
  assert.equal(dimOf(-1), 0.85);
  assert.ok(dimOf(0.01) <= 0.85);
});

test('the layer is four strips around the code and none over it', () => {
  const screen = { width: 390, height: 800 }, hole = { x: 45, y: 150, w: 300, h: 300 };
  const strips = around(screen, hole);
  assert.deepEqual(strips, [
    { x: 0, y: 0, w: 390, h: 150 }, // above
    { x: 0, y: 450, w: 390, h: 350 }, // below
    { x: 0, y: 150, w: 45, h: 300 }, // left
    { x: 345, y: 150, w: 45, h: 300 }, // right
  ]);
  const area = strips.reduce((n, r) => n + r.w * r.h, 0);
  assert.equal(area, 390 * 800 - 300 * 300);
});

test('a code that touches an edge leaves no strip there, and one off the screen is cut to it', () => {
  const screen = { width: 100, height: 100 };
  assert.deepEqual(around(screen, { x: 0, y: 0, w: 100, h: 40 }), [{ x: 0, y: 40, w: 100, h: 60 }]);
  assert.deepEqual(around(screen, { x: -10, y: 20, w: 50, h: 50 }), [
    { x: 0, y: 0, w: 100, h: 20 }, { x: 0, y: 70, w: 100, h: 30 }, { x: 40, y: 20, w: 60, h: 50 },
  ]);
});

test('a code with no size, or none yet measured, leaves the whole screen as it is', () => {
  assert.deepEqual(around({ width: 100, height: 100 }, { x: 10, y: 10, w: 0, h: 50 }), []);
  assert.deepEqual(around({ width: 100, height: 100 }, null), []);
});
