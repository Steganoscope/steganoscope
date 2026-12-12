import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelsOf, plan, schedule, spread, MAX_SIDE_REPEATS } from '../src/lib/ladder.ts';
import { parseLevels } from '../src/lib/layers.ts';

test('a big picture gets a rung for every step of the ladder, a small one only what is smaller than itself', () => {
  assert.deepEqual(plan(1600, 1200).map(r => [r.width, r.height]), [[320, 240], [800, 600], [1600, 1200]]);
  assert.deepEqual(plan(1200, 900).map(r => [r.width, r.height]), [[320, 240], [1200, 900]], 'no rung that is hardly smaller than the one above');
  assert.deepEqual(plan(900, 1600).map(r => [r.width, r.height]), [[180, 320], [450, 800], [900, 1600]], 'a tall picture is cut by its long side');
  assert.deepEqual(plan(480, 360).map(r => [r.width, r.height]), [[480, 360]]);
});

test('every rung is cut into tiles of a multiple of 16, a few dozen at most, and the last row and column cover the rest', () => {
  for (const [w, h] of [[1600, 1200], [1200, 900], [900, 1600], [640, 480], [1600, 400], [333, 777]]) {
    for (const r of plan(w, h)) {
      assert.equal(r.tile % 16, 0);
      assert.equal(r.cols, Math.ceil(r.width / r.tile));
      assert.equal(r.rows, Math.ceil(r.height / r.tile));
      assert.ok(r.cols * r.rows >= 1 && r.cols * r.rows <= 40, `${w}x${h}: ${r.width}x${r.height} has ${r.cols * r.rows} tiles`);
    }
  }
});

test('the rungs are told to the receiver in a short text, and read back to the same rungs', () => {
  const rungs = plan(1600, 1200), text = levelsOf(rungs);
  assert.match(text, /^[0-9A-Za-z:,.]{1,200}$/);
  const total = rungs.reduce((n, r) => n + r.cols * r.rows, 0);
  const read = parseLevels(text, total);
  assert.deepEqual(read.map(r => [r.width, r.height, r.tile, r.cols, r.rows]), rungs.map(r => [r.width, r.height, r.tile, r.cols, r.rows]));
  assert.deepEqual(read.map(r => r.first), rungs.map((_, i) => rungs.slice(0, i).reduce((n, r) => n + r.cols * r.rows, 0)));
});

test('the order of the tiles of a rung is a permutation that spreads: any start of it covers the picture evenly', () => {
  for (const [cols, rows] of [[1, 1], [2, 2], [3, 2], [6, 5], [5, 4], [7, 1], [1, 7]]) {
    const order = spread(cols, rows);
    assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: cols * rows }, (_, i) => i), `${cols}x${rows}`);
  }
  const order = spread(6, 5);
  assert.notDeepEqual(order, Array.from({ length: 30 }, (_, i) => i), 'not row by row');
  const quadrant = (i: number) => (i % 6 < 3 ? 0 : 1) + (Math.floor(i / 6) < 2.5 ? 0 : 2);
  assert.equal(new Set(order.slice(0, 8).map(quadrant)).size, 4, 'a quarter of the tiles already reach every quarter of the picture');
  // Any run of a third of the order, from wherever it starts, reaches almost every column and row of the grid.
  for (let from = 0; from + 10 <= 30; from++) {
    const run = order.slice(from, from + 10);
    assert.ok(new Set(run.map(i => i % 6)).size >= 5, `columns, from ${from}`);
    assert.ok(new Set(run.map(i => Math.floor(i / 6))).size >= 4, `rows, from ${from}`);
  }
});

// A realistic ladder: sizes in bytes of the tiles of a 1600 x 1200 picture of about 150 KB.
function loop() {
  const rungs = plan(1600, 1200), sizes: number[] = [];
  const total = [10_000, 40_000, 150_000];
  rungs.forEach((r, i) => { for (let t = 0; t < r.cols * r.rows; t++) sizes.push(Math.round(total[i] / (r.cols * r.rows))); });
  return { rungs, sizes, order: schedule(rungs, sizes) };
}

test('every tile is in the order, and repeats are kept to a quarter of the bytes, and to the most a sender takes', () => {
  const { sizes, order } = loop();
  assert.deepEqual([...new Set(order)].sort((a, b) => a - b), sizes.map((_, i) => i));
  const base = sizes.reduce((a, b) => a + b, 0), sent = order.reduce((n, i) => n + sizes[i], 0);
  assert.ok(sent <= base * 1.25 + 1, `${sent} against ${base}`);
  assert.ok(sent > base * 1.1, 'and they are used');
  assert.ok(order.length <= MAX_SIDE_REPEATS * sizes.length);
});

test('the small rungs come round several times in a loop, the top once', () => {
  const { rungs, order } = loop(), count = (r: number) => {
    const first = rungs.slice(0, r).reduce((n, x) => n + x.cols * x.rows, 0), n = rungs[r].cols * rungs[r].rows;
    return order.filter(i => i >= first && i < first + n).length / n;
  };
  assert.equal(count(2), 1);
  assert.ok(count(0) >= 3, `the smallest comes ${count(0)} times`);
  assert.ok(count(1) >= 1 && count(1) <= 2);
});

test('whoever joins at any point of the loop after a third of the loop has the smallest rung whole and a spread share of the top', () => {
  const { rungs, order } = loop(), n = order.length;
  const first = (r: number) => rungs.slice(0, r).reduce((k, x) => k + x.cols * x.rows, 0), size = (r: number) => rungs[r].cols * rungs[r].rows;
  for (let start = 0; start < n; start += 3) {
    const window = new Set<number>();
    for (let i = 0; i < Math.ceil(n * 0.35); i++) window.add(order[(start + i) % n]);
    const have = (r: number) => [...window].filter(t => t >= first(r) && t < first(r) + size(r)).length / size(r);
    assert.equal(have(0), 1, `from ${start}: the smallest rung is whole after a third of the loop`);
    assert.ok(have(2) >= 0.2, `from ${start}: ${have(2)} of the top rung`);
  }
});

test('a picture of one rung is its tiles in spread order, once each', () => {
  const rungs = plan(480, 360), sizes = Array(rungs[0].cols * rungs[0].rows).fill(3000);
  assert.deepEqual(schedule(rungs, sizes), spread(rungs[0].cols, rungs[0].rows));
});
