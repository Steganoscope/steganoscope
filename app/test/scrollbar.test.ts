import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bar, hit, offsetAt, thumb } from '../src/lib/scrollbar.ts';

const g = bar(1000, 50); // the code's side and the margin around it

test('a touch on the strip at the right edge is on the bar: between its ends it drags, at the ends it jumps', () => {
  assert.deepEqual(hit({ x: 500, y: 500 }, g), null);
  assert.equal(hit({ x: 1000, y: -40 }, g)?.kind, 'up');
  assert.equal(hit({ x: 1000, y: 1040 }, g)?.kind, 'down');
  assert.equal(hit({ x: 1000, y: 500 }, g)?.kind, 'bar');
  assert.equal(hit({ x: 800, y: 500 }, g), null);
});

test('the thumb is as long as the share of the text in view, and sits where the text is', () => {
  const track = g.bottom - g.top;
  const a = thumb(0, 4400, 1100, g), b = thumb(4400, 4400, 1100, g);
  assert.ok(Math.abs((a.to - a.from) - track * 1100 / 5500) < 1);
  assert.equal(a.from, g.top);
  assert.ok(Math.abs(b.to - g.bottom) < 1e-9);
  assert.ok(thumb(0, 1e6, 1100, g).to - g.top >= 60, 'never too small to see');
  assert.deepEqual(thumb(0, 0, 1100, g), { from: g.top, to: g.bottom });
});

test('a finger on the track puts the middle of the thumb under it, and the text where that puts it', () => {
  const t = thumb(0, 4400, 1100, g), half = (t.to - t.from) / 2;
  assert.equal(offsetAt(g.top + half, 4400, 1100, g), 0);
  assert.equal(offsetAt(g.bottom - half, 4400, 1100, g), 4400);
  assert.equal(offsetAt(g.top - 500, 4400, 1100, g), 0);
  assert.equal(offsetAt(g.bottom + 500, 4400, 1100, g), 4400);
  const mid = offsetAt((g.top + g.bottom) / 2, 4400, 1100, g);
  assert.ok(Math.abs(mid - 2200) < 1);
});
