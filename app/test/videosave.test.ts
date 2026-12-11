import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipOf } from '../src/lib/videosave.ts';
import { packGroup } from '../src/lib/videogroup.ts';
import type { Item } from '../src/lib/receive.ts';

const b = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 3 + seed) & 255);
const group = (g: number, sps = b(11, 1)) => packGroup({ sps, pps: b(4, 2), frames: [b(20, g), b(10, g + 1)], audio: g === 1 ? new Uint8Array(0) : b(30, g) });
const item = (parts: (Uint8Array | undefined)[], levels = 'video:96x72x2'): Item => ({
  id: 'v', header: { name: 'a.mp4', mime: 'video/mp4', segments: parts.length, width: 96, height: 72, levels, wave: new Uint8Array(), content: new Uint8Array() },
  parts, got: parts.filter(Boolean).length, first: 0, latest: 0,
});

test('a whole clip gives what the mp4 is made from', () => {
  const c = clipOf(item([group(0), group(1), group(2)]));
  assert.ok(c);
  assert.equal(c.width, 96);
  assert.equal(c.height, 72);
  assert.deepEqual(c.sps, b(11, 1));
  assert.deepEqual(c.pps, b(4, 2));
  assert.equal(c.groups.length, 3);
  assert.deepEqual(c.groups[2], [b(20, 2), b(10, 3)]);
  assert.deepEqual(c.audio.map(a => a.length), [30, 0, 30]);
});

test('a clip that is not all here, or not a clip, is not saved', () => {
  assert.equal(clipOf(item([group(0), undefined, group(2)])), null);
  assert.equal(clipOf(item([group(0), b(5, 1)])), null, 'a second that is no group');
  assert.equal(clipOf(item([group(0), group(1, b(11, 9))])), null, 'a second with other parameter sets');
  assert.equal(clipOf(item([group(0)], '')), null);
  assert.equal(clipOf(item([group(0)], 'kbps:8,16,32')), null);
  assert.equal(clipOf(item([])), null);
});
