import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FRAMES, MAX_GROUP, packGroup, parseGroup } from '../src/lib/videogroup.ts';

const bytes = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed) & 255);
const sample = () => ({ sps: bytes(11, 3), pps: bytes(4, 9), frames: [bytes(900, 1), bytes(120, 2), bytes(80, 3), bytes(95, 4), bytes(60, 5), bytes(70, 6)], audio: bytes(1030, 8) });

test('a second of video and its sound, packed and read back', () => {
  const g = sample();
  const back = parseGroup(packGroup(g));
  assert.ok(back);
  assert.deepEqual(back.sps, g.sps);
  assert.deepEqual(back.pps, g.pps);
  assert.equal(back.frames.length, 6);
  back.frames.forEach((f, i) => assert.deepEqual(f, g.frames[i]));
  assert.deepEqual(back.audio, g.audio);
});

test('a clip without sound has an empty sound part', () => {
  const back = parseGroup(packGroup({ ...sample(), audio: new Uint8Array() }));
  assert.ok(back);
  assert.equal(back.audio.length, 0);
});

test('the layout is fixed: version, parameter sets, frame sizes, sound size, then the bytes', () => {
  const packed = packGroup({ sps: Uint8Array.of(1, 2), pps: Uint8Array.of(3), frames: [Uint8Array.of(4, 5, 6), Uint8Array.of(7)], audio: Uint8Array.of(8, 9) });
  assert.deepEqual([...packed], [1, 2, 1, 2, 1, 3, 2, 0, 3, 0, 1, 0, 2, 4, 5, 6, 7, 8, 9]);
});

test('nothing that is not a whole group is read, however it is cut or changed', () => {
  const packed = packGroup(sample());
  for (let n = 0; n < packed.length; n++) assert.equal(parseGroup(packed.subarray(0, n)), null, `cut at ${n}`);
  assert.equal(parseGroup(Uint8Array.from([...packed, 0])), null, 'a byte too many');
  const wrong = Uint8Array.from(packed);
  wrong[0] = 2;
  assert.equal(parseGroup(wrong), null, 'a version it does not know');
});

test('sizes that are zero, too many or larger than what is there are refused before anything is made', () => {
  const edit = (f: (b: number[]) => void) => { const b = [...packGroup({ sps: Uint8Array.of(1), pps: Uint8Array.of(2), frames: [Uint8Array.of(3)], audio: Uint8Array.of(4) })]; f(b); return Uint8Array.from(b); };
  // layout: 0 version, 1 spsLen, 2 sps, 3 ppsLen, 4 pps, 5 frames, 6-7 frame size, 8-9 sound size, 10 frame, 11 sound
  assert.equal(parseGroup(edit(b => { b[1] = 0; })), null, 'no sps');
  assert.equal(parseGroup(edit(b => { b[3] = 0; })), null, 'no pps');
  assert.equal(parseGroup(edit(b => { b[5] = 0; })), null, 'no frames');
  assert.equal(parseGroup(edit(b => { b[5] = 255; })), null, 'more frames than allowed');
  assert.equal(parseGroup(edit(b => { b[6] = 0; b[7] = 0; })), null, 'an empty frame');
  assert.equal(parseGroup(edit(b => { b[6] = 255; b[7] = 255; })), null, 'a frame larger than the group');
  assert.equal(parseGroup(edit(b => { b[8] = 255; b[9] = 255; })), null, 'sound larger than the group');
});

test('what is packed is within bounds too', () => {
  const g = sample();
  assert.throws(() => packGroup({ ...g, frames: [] }));
  assert.throws(() => packGroup({ ...g, frames: Array.from({ length: MAX_FRAMES + 1 }, () => bytes(2)) }));
  assert.throws(() => packGroup({ ...g, sps: new Uint8Array() }));
  assert.throws(() => packGroup({ ...g, pps: new Uint8Array() }));
  assert.throws(() => packGroup({ ...g, sps: bytes(256) }));
  assert.throws(() => packGroup({ ...g, frames: [new Uint8Array()] }));
  assert.throws(() => packGroup({ ...g, frames: [bytes(MAX_GROUP)] }), 'a group over the limit');
  assert.doesNotThrow(() => packGroup({ ...g, frames: Array.from({ length: MAX_FRAMES }, () => bytes(10)) }));
  assert.ok(MAX_GROUP < 1 << 16, 'a group and what seals it fit a unit');
});

test('bytes of any kind never make it throw', () => {
  let seed = 12345;
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
  for (let i = 0; i < 3000; i++) {
    const b = Uint8Array.from({ length: next() % 80 }, () => next() & 255);
    if (b.length) b[0] = 1;
    const g = parseGroup(b);
    if (g) assert.equal(packGroup(g).length, b.length, 'what is read is what was there');
  }
});
