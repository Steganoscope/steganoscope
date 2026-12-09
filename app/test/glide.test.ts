import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glide, SETTLE } from '../src/lib/glide.ts';

// Runs a glide to rest in steps of `dt` milliseconds: how far it went, and how long it took.
function run(velocity: number, dt: number) {
  let v = velocity, moved = 0, ms = 0;
  while (v !== 0 && ms < 10000) {
    const g = glide(v, dt);
    moved += g.move; v = g.velocity; ms += dt;
  }
  return { moved, ms };
}

test('a flick keeps going the way it was going, slows down, and comes to rest', () => {
  const up = run(-2, 30), down = run(2, 30);
  assert.ok(up.moved < -500 && down.moved > 500);
  assert.ok(Math.abs(up.moved + down.moved) < 1e-9);
  assert.ok(up.ms > 300 && up.ms < 3000);
  assert.equal(glide(SETTLE / 2, 30).velocity, 0);
});

test('how far it goes does not depend on how often it is stepped', () => {
  const a = run(1.5, 30), b = run(1.5, 8);
  assert.ok(Math.abs(a.moved - b.moved) / b.moved < 0.03);
});

test('a faster flick goes further, in proportion', () => {
  const slow = run(1, 16).moved, fast = run(3, 16).moved;
  assert.ok(Math.abs(fast / slow - 3) < 0.15);
});
