import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawing, parseLevels, previewing } from '../src/lib/layers.ts';
import type { Item } from '../src/lib/receive.ts';

const header = (levels: string, segments: number, content = new Uint8Array([1])) =>
  ({ name: 'p.webp', mime: 'image/webp', segments, width: 640, height: 480, levels, wave: new Uint8Array(), content });
const item = (levels: string, segments: number, have: number[], content?: Uint8Array): Item => {
  const parts = new Array<Uint8Array | undefined>(segments).fill(undefined);
  for (const i of have) parts[i] = new Uint8Array([i + 1]);
  return { id: 'x', header: header(levels, segments, content), parts, got: have.length, first: 0, latest: 0 };
};

test('what the receiver reads of the levels is bounded', () => {
  assert.deepEqual(parseLevels('', 4), []);
  assert.deepEqual(parseLevels('-', 4), []);
  assert.equal(parseLevels('320x240x160', 4).length, 1);
  assert.deepEqual(parseLevels('320x240x160', 5), [], 'the tiles must add up to the segments');
  for (const bad of ['320x240', '320x240x0', '0x240x160', '320x240x160,', 'ax240x160', '320x240x160,160x120x160', '320x240x15', '100000x100000x16', '320x240x160,640x480x240.5'])
    assert.deepEqual(parseLevels(bad, 4), [], bad);
  assert.deepEqual(parseLevels(Array(9).fill('16x16x16').map((s, i) => `${16 * (i + 1)}x${16 * (i + 1)}x16`).join(','), 0), []);
});

test('rungs must grow, and a rung may not have more than a few thousand tiles', () => {
  assert.deepEqual(parseLevels('640x480x160,320x240x160', 24), []);
  assert.deepEqual(parseLevels('4000x4000x16', 62500), []);
});

test('only a picture with a preview or tiles can be saved before it is whole', () => {
  assert.equal(previewing(item('', 1, [])), false, 'a plain picture is not shown before it is whole');
  assert.equal(previewing(item('320x240x160,640x480x240', 4 + 6, [], new Uint8Array(0))), false, 'without its preview, nothing yet');
  assert.equal(previewing(item('320x240x160,640x480x240', 4 + 6, [])), true);
});

test('the drawing: the preview first, then each rung from the smallest, tiles at their place in the picture', () => {
  const levels = '320x240x160,640x480x240'; // 2x2 tiles, then 3x2
  const none = drawing(item(levels, 10, []));
  assert.deepEqual(none.map(d => d.layer), ['preview']);
  assert.deepEqual([none[0].x, none[0].y, none[0].width, none[0].height], [0, 0, 640, 480]);

  const some = drawing(item(levels, 10, [3, 6, 9]));
  assert.deepEqual(some.map(d => d.layer), ['preview', 0, 1, 1]);
  const [, small, a, b] = some;
  assert.deepEqual([small.index, small.x, small.y, small.width, small.height], [3, 320, 320, 320, 160], "the second row and column of the small rung (its last row is half a tile), doubled to the picture");
  assert.deepEqual([a.index, a.x, a.y, a.width, a.height], [6, 480, 0, 160, 240], 'the first rung is 640 wide: no scaling, and the last column is narrower');
  assert.deepEqual([b.index, b.x, b.y, b.width, b.height], [9, 480, 240, 160, 240]);
});

test('without levels there is nothing but the plain picture', () => {
  assert.deepEqual(drawing(item('', 1, [0])), []);
});
