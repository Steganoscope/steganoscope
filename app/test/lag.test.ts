import { test } from 'node:test';
import assert from 'node:assert/strict';
import { watchLag } from '../src/lib/lag.ts';

// A clock moved by hand and the one timer the watcher keeps. `tick(late)` lets the timer fire `late` milliseconds after it was due.
function harness(every = 100, over = 120) {
  let t = 0, due: { at: number; fn: () => void } | null = null;
  const noted: number[] = [];
  const stop = watchLag({ now: () => t, after: (ms, fn) => { due = { at: t + ms, fn }; return () => { due = null; }; }, note: ms => noted.push(ms), every, over });
  return { noted, stop, tick(late = 0) { assert.ok(due, 'a timer is waiting'); const d = due!; due = null; t = d.at + late; d.fn(); }, waiting: () => due !== null };
}

test('a thread that keeps up notes nothing', () => {
  const h = harness();
  for (let i = 0; i < 50; i++) h.tick(i % 3 * 10);
  assert.deepEqual(h.noted, []);
});

test('a stall is noted with how long the thread was held, and not a small delay', () => {
  const h = harness();
  h.tick(0); h.tick(400); h.tick(100); h.tick(500);
  assert.deepEqual(h.noted, [400, 500]);
});

test('stopping it stops the timer, and nothing is noted after', () => {
  const h = harness();
  h.tick(300);
  h.stop();
  assert.equal(h.waiting(), false);
  assert.deepEqual(h.noted, [300]);
});
