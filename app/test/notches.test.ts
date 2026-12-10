import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, SPEEDS, START_SPEED, offered, startBlock } from '../src/lib/notches.ts';

// Each notch changes what is sent by about the same share, so that none of them is a leap and none a nudge.
const steps = (list: number[]) => list.slice(1).map((x, i) => x / list[i]);

test('the notches of both sliders ascend, each a similar share above the one before', () => {
  for (const list of [BLOCKS, SPEEDS]) {
    assert.deepEqual(list, [...list].sort((a, b) => a - b));
    for (const step of steps(list)) assert.ok(step >= 1.2 && step <= 1.6, `step ${step} of ${list}`);
  }
  // Density is spread evenly enough to tell: the most and the least of its steps are within a tenth of each other.
  const density = steps(BLOCKS);
  assert.ok(Math.max(...density) / Math.min(...density) < 1.1);
});

test('both lists have a middle notch', () => {
  assert.equal(SPEEDS.length % 2, 1);
  assert.equal(BLOCKS.length % 2, 1);
});

test('the density offers only notches that make different codes, an odd number of them', () => {
  assert.deepEqual(offered(1228), [250, 375, 560, 840, 1260]);
  assert.deepEqual(offered(700), [375, 560, 840]);
  assert.deepEqual(offered(300), [375]);
  assert.deepEqual(offered(0), [250]);
  assert.deepEqual(offered(534_000), BLOCKS);
  for (let total = 0; total < 600_000; total += 97) {
    const list = offered(total);
    assert.equal(list.length % 2, 1, `${total} bytes`);
    // They end at the first notch that holds everything (the last, for what is longer than any), none above it:
    // what is denser makes the same code.
    const first = BLOCKS.findIndex(b => b >= total), last = first < 0 ? BLOCKS.length - 1 : first;
    assert.equal(list[list.length - 1], BLOCKS[last], `${total} bytes`);
    assert.deepEqual(list, BLOCKS.slice(last + 1 - list.length, last + 1), `${total} bytes`);
  }
});

// The sliders start in the middle of what they offer, whatever is sent: a short text has fewer notches than a
// picture, and its slider still starts in the middle.
test('both sliders start at the middle of their notches', () => {
  assert.equal(START_SPEED, SPEEDS[(SPEEDS.length - 1) / 2]);
  for (let total = 0; total < 600_000; total += 97) {
    const list = offered(total);
    assert.equal(startBlock(total), list[(list.length - 1) / 2], `${total} bytes`);
  }
  assert.equal(startBlock(1228), 560);
  assert.equal(startBlock(700), 560);
  assert.equal(startBlock(300), 375);
  assert.equal(startBlock(534_000), 840);
});
