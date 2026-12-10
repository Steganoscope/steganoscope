import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelsOfKbps, parseKbps, soundClarity, soundHoles, soundSchedule, soundView, LOW_ROUNDS, MIN_PIECES } from '../src/lib/soundrungs.ts';
import type { Item } from '../src/lib/receive.ts';

const item = (levels: string, segments: number, have: number[], first = 0): Item => {
  const parts = new Array<Uint8Array | undefined>(segments).fill(undefined);
  for (const i of have) parts[i] = new Uint8Array([i + 1]);
  return { id: 'x', header: { name: 'v.aac', mime: 'audio/aac', segments, width: 4096, height: 1024, levels, wave: new Uint8Array(), content: new Uint8Array() }, parts, got: have.length, first, latest: have.at(-1) ?? 0 };
};

test('the rungs go in the header as kbit/s and are read back within bounds', () => {
  assert.equal(levelsOfKbps([8, 16, 32]), 'kbps:8,16,32');
  assert.deepEqual(parseKbps('kbps:8,16,32', 12), { kbps: [8, 16, 32], count: 4 });
  assert.equal(parseKbps('', 12), null);
  assert.equal(parseKbps('-', 12), null);
  assert.equal(parseKbps('text:5000', 12), null);
  assert.equal(parseKbps('kbps:8,16,32', 13), null, 'the pieces must divide among the rungs');
  assert.equal(parseKbps('kbps:8,16,32', 0), null);
  for (const bad of ['kbps:', 'kbps:8,', 'kbps:0', 'kbps:8,8', 'kbps:16,8', 'kbps:8.5', 'kbps:99999', 'kbps:1,2,3,4,5', 'kbps:a'])
    assert.equal(parseKbps(bad, 12), null, bad);
});

test('for each second the best rung held is what is heard', () => {
  const v = soundView(item('kbps:8,16,32', 12, [0, 1, 2, 5, 11])); // rungs of 4 pieces: 0..3, 4..7, 8..11
  assert.equal(v.parts.length, 4);
  assert.deepEqual(v.parts.map(p => p && p[0]), [1, 6, 3, 12], 'piece 1 from the middle rung (6, not the lowest), 3 from the top (12)');
  assert.equal(v.got, 4);
  assert.equal(v.header.height, 1024);
});

test('a sound of one rung is left as it is', () => {
  const one = item('', 4, [1]);
  assert.equal(soundView(one), one);
  const bad = item('kbps:8,16,32', 13, [1]);
  assert.equal(soundView(bad), bad);
});

test('where someone came in and where the sender is are places in the clip', () => {
  const v = soundView(item('kbps:8,16,32', 12, [6], 6));
  assert.equal(v.first, 2);
  assert.equal(v.latest, 2);
});

test('sound starts where the lowest rung came in, which then runs ahead of it, rather than at whatever piece came first', () => {
  // Rungs of 4 pieces; a piece of the middle rung (6, second 2) came first, then the lowest rung's second 1.
  const it = { ...item('kbps:8,16,32', 12, [6, 1], 6), low: 1 };
  assert.equal(soundView(it).first, 1);
  assert.equal(soundView({ ...it, low: undefined }).first, 2, 'with none of the lowest rung yet, where it came in');
});

test('how clear each second is: 0 for the lowest rung to 1 for the top, nothing where it has not come', () => {
  assert.deepEqual(soundClarity(item('kbps:8,16,32', 12, [0, 1, 2, 5, 11])), [0, 0.5, 0, 1]);
  assert.deepEqual(soundClarity(item('kbps:8,16', 6, [1, 5])), [undefined, 0, 1]);
  assert.deepEqual(soundClarity(item('', 4, [1, 3])), [undefined, 1, undefined, 1], 'a sound of one rung is as clear as it gets');
});

test('the schedule: every segment, the lowest rung several times round, each rung in time order', () => {
  const n = MIN_PIECES + 2, order = soundSchedule(n, 3);
  assert.equal(order.length, n * (LOW_ROUNDS + 2));
  const times = new Map<number, number>();
  for (const s of order) times.set(s, (times.get(s) ?? 0) + 1);
  assert.equal(times.size, 3 * n);
  for (let s = 0; s < 3 * n; s++) assert.equal(times.get(s), s < n ? LOW_ROUNDS : 1, `segment ${s}`);
  for (let r = 0; r < 3; r++) {
    const mine = order.filter(s => Math.floor(s / n) === r).map(s => s % n);
    mine.forEach((p, i) => assert.equal(p, i % n, `rung ${r} goes in time order`));
  }
  assert.equal(Math.floor(order[0] / n), 0, 'the lowest rung starts the loop');
  assert.ok(Math.max(...times.values()) <= 8, 'a segment is named at most as often as the core allows');
});

test('the rounds of the lowest rung are spread over the loop', () => {
  const n = 20, order = soundSchedule(n, 3);
  const starts = order.map((s, i) => [s, i]).filter(([s]) => s === 0).map(([, i]) => i);
  assert.equal(starts.length, LOW_ROUNDS);
  for (let i = 1; i < starts.length; i++) {
    const gap = starts[i] - starts[i - 1];
    assert.ok(gap > order.length / LOW_ROUNDS * 0.6 && gap < order.length / LOW_ROUNDS * 1.4, `gap ${gap}`);
  }
});

test('one rung needs no schedule', () => {
  assert.deepEqual(soundSchedule(20, 1), []);
});

test('holes are the few seconds missing between seconds that have come', () => {
  assert.deepEqual(soundHoles(item('', 8, [0, 1, 3, 4])), [2]);
  assert.deepEqual(soundHoles(item('', 8, [0, 1, 4, 5])), [2, 3], 'a hole of two');
  assert.deepEqual(soundHoles(item('', 12, [0, 1, 6, 7])), [], 'too long to be left out, so not a hole but what is yet to come');
  assert.deepEqual(soundHoles(item('', 8, [2, 3])), [], 'the edges are not holes');
  assert.deepEqual(soundHoles(item('', 8, [])), []);
  // in rungs, a second is here if any rung has it: of 4 seconds, the lowest rung's first and last and the middle rung's third
  assert.deepEqual(soundHoles(item('kbps:8,16', 8, [0, 3, 6])), [1]);
});
