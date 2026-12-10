import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LAG, TICK, typedStep } from '../src/lib/typing.ts';

// Typing out what has arrived: however much there is, it is all shown within the lag, never faster than it is there.
test('what has arrived is typed out within the lag, whatever its length', () => {
  for (const gap of [1, 7, 50, 300, 1200, 5000, 100_000]) {
    let left = gap, ticks = 0;
    while (left > 0 && ticks < 1000) {
      const step = typedStep(left, LAG - ticks * TICK);
      assert.ok(step >= 1 && step <= left, `step ${step} of ${left}`);
      left -= step;
      ticks++;
    }
    assert.equal(left, 0);
    assert.ok(ticks * TICK <= LAG + TICK, `${gap} characters took ${ticks * TICK} ms`);
  }
});

test('past its deadline, the rest is shown at once', () => {
  assert.equal(typedStep(40, 0), 40);
  assert.equal(typedStep(40, -500), 40);
});

test('a short text is typed a character or a few at a time, not all at once', () => {
  assert.ok(typedStep(20, LAG) < 20);
});
