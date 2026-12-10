import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busiest } from '../src/lib/detail.ts';

test('it finds the busy square in a flat picture', () => {
  const w = 120, h = 80, luma = new Uint8Array(w * h).fill(100);
  for (let y = 50; y < 70; y++) for (let x = 80; x < 100; x++) luma[y * w + x] = (x + y) % 2 ? 0 : 255; // a checkerboard
  const at = busiest(luma, w, h, 20);
  assert.ok(Math.abs(at.x - 90 / w) < 0.1 && Math.abs(at.y - 60 / h) < 0.15, JSON.stringify(at));
});

test('a flat picture, or a tiny one, gives a place inside it', () => {
  const flat = busiest(new Uint8Array(100 * 100).fill(7), 100, 100, 30);
  assert.ok(flat.x > 0 && flat.x < 1 && flat.y > 0 && flat.y < 1);
  const tiny = busiest(new Uint8Array(6).fill(1), 3, 2, 50);
  assert.ok(tiny.x > 0 && tiny.x <= 1 && tiny.y > 0 && tiny.y <= 1);
});
