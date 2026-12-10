import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ZOOM, SPAN, gap, zoomed } from '../src/lib/zoom.ts';

test('the gap is measured between exactly two fingers', () => {
  assert.equal(gap([{ pageX: 0, pageY: 0 }, { pageX: 30, pageY: 40 }]), 50);
  assert.equal(gap([{ pageX: 0, pageY: 0 }]), null);
  assert.equal(gap([]), null);
  assert.equal(gap([{ pageX: 0, pageY: 0 }, { pageX: 1, pageY: 1 }, { pageX: 2, pageY: 2 }]), null);
});

test('pulling the fingers apart zooms in, pushing them together zooms out, within the range', () => {
  assert.equal(zoomed(0, 100, 100), 0);
  assert.ok(zoomed(0, 100, 150) > 0 && zoomed(0, 100, 150) < MAX_ZOOM);
  assert.equal(zoomed(0, 100, 100 + SPAN), MAX_ZOOM);
  assert.equal(zoomed(0, 100, 100 + 5 * SPAN), MAX_ZOOM, 'no further than the end of the range');
  assert.equal(zoomed(0.1, 200, 100 - SPAN), 0, 'and not below none');
  assert.ok(zoomed(0.2, 150, 100) < 0.2);
});
