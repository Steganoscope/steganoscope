import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawnSize } from '../src/lib/codesize.ts';

// Every code fills its box, whatever its density: the sizes of the notches differ in modules, not in width.
test('a code is as wide as its box, in whole screen pixels', () => {
  for (const [box, ratio] of [[359, 2], [386, 3], [359.4, 3], [300.7, 2]]) {
    const wide = drawnSize(box, ratio);
    assert.ok(wide <= box && box - wide < 1 / ratio, `${wide} in ${box} at ${ratio}x`);
    assert.equal(Number.isInteger(wide * ratio), true);
  }
});
