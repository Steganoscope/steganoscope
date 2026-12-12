import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUTTON, CLOSE, fan } from '../src/lib/fan.ts';

const anchor = { x: 195, y: 790 };
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test('five buttons fan out above the anchor, left to right, mirrored about it', () => {
  const p = fan(5, anchor, 390);
  assert.equal(p.length, 5);
  near(p[2].x, anchor.x);
  assert.ok(p[2].y < p[1].y && p[1].y < p[0].y, 'the middle one is the highest, the ends the lowest');
  for (let i = 0; i < 5; i++) { near(p[i].x + p[4 - i].x, 2 * anchor.x); near(p[i].y, p[4 - i].y); }
  for (let i = 1; i < 5; i++) assert.ok(p[i].x > p[i - 1].x, 'in order, left to right');
});

test('all of them are above the anchor, a button\'s width apart at the least', () => {
  for (const width of [320, 375, 390, 430]) {
    const p = fan(5, { x: width / 2, y: 790 }, width);
    for (const q of p) assert.ok(q.y < 790);
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++)
      assert.ok(Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y) >= 72 + 4, `${i} and ${j} touch at width ${width}`);
    assert.ok(Math.hypot(p[2].x - width / 2, p[2].y - 790) >= 72 + 4, 'and clear of the close button');
  }
});

test('they stay on the screen, also on a narrow one', () => {
  for (const width of [320, 375, 390, 430]) {
    for (const q of fan(5, { x: width / 2, y: 790 }, width)) {
      assert.ok(q.x - 36 >= 4 && q.x + 36 <= width - 4, `a button leaves a ${width} wide screen`);
    }
  }
});

test('a fan of one goes straight up, of none is empty', () => {
  const p = fan(1, anchor, 390);
  near(p[0].x, anchor.x);
  assert.ok(p[0].y < anchor.y);
  assert.deepEqual(fan(0, anchor, 390), []);
});

test('the close button is 52 points: smaller than the options, and still above the 44-point minimum for a tap', () => {
  assert.equal(CLOSE, 52);
  assert.ok(CLOSE < BUTTON);
  assert.ok(CLOSE >= 44);
});
