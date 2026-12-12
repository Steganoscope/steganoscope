import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asEncoded, videoParcel, MAX_GROUPS } from '../src/lib/videoparcel.ts';
import { parseGroup } from '../src/lib/videogroup.ts';
import { parseVideo } from '../src/lib/videorungs.ts';

const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 5 + seed) & 255);
const encoded = (groups: number, frames = 6) => ({
  width: 96, height: 72, seconds: groups * 1.024, sps: bytes(11, 1), pps: bytes(4, 2),
  groups: Array.from({ length: groups }, (_, g) => Array.from({ length: frames }, (_, f) => bytes(100 + f, g * 10 + f))),
});

test('a clip becomes a segment for each second, with that second of sound in it', () => {
  const audio = Array.from({ length: 4 }, (_, i) => bytes(500, 40 + i));
  const p = videoParcel('holiday.MOV', encoded(4), audio, bytes(300, 9));
  assert.equal(p.name, 'holiday.mp4');
  assert.equal(p.mime, 'video/mp4');
  assert.equal(p.width, 96);
  assert.equal(p.height, 72);
  assert.equal(p.levels, 'video:96x72x6');
  assert.deepEqual(p.preview, bytes(300, 9), 'the poster travels in the header');
  assert.equal(p.segments.length, 4);
  assert.deepEqual(p.order, [], 'one rung is sent in time order');
  assert.deepEqual(parseVideo(p.levels, p.segments.length)?.count, 4);
  p.segments.forEach((s, i) => {
    const g = parseGroup(s);
    assert.ok(g);
    assert.equal(g.frames.length, 6);
    assert.deepEqual(g.audio, audio[i]);
  });
});

test('sound that is shorter or longer than the picture is made to fit it', () => {
  const short = videoParcel('a.mp4', encoded(3), [bytes(50, 1)], new Uint8Array());
  assert.deepEqual(short.segments.map(s => parseGroup(s)!.audio.length), [50, 0, 0]);
  const long = videoParcel('a.mp4', encoded(2), [bytes(5, 1), bytes(5, 2), bytes(5, 3)], new Uint8Array());
  assert.equal(long.segments.length, 2);
  const none = videoParcel('a.mp4', encoded(2), [], new Uint8Array());
  assert.ok(none.segments.every(s => parseGroup(s)!.audio.length === 0), 'a clip without sound');
});

test('the loudness of the sound goes in the header, and a clip without sound has none', () => {
  const wave = Uint8Array.from({ length: 48 }, (_, i) => (i * 5) & 255);
  assert.deepEqual(videoParcel('a.mp4', encoded(2), [bytes(5, 1)], new Uint8Array(), wave).wave, wave);
  assert.deepEqual(videoParcel('a.mp4', encoded(2), [bytes(5, 1)], new Uint8Array()).wave, new Uint8Array(0));
  assert.deepEqual(videoParcel('a.mp4', encoded(2), [], new Uint8Array(), wave).wave, new Uint8Array(0), 'no sound, no wave to draw');
});

test('what cannot be sent is refused', () => {
  assert.throws(() => videoParcel('a.mp4', encoded(0), [], new Uint8Array()), /no picture|nothing/i);
  assert.throws(() => videoParcel('a.mp4', encoded(MAX_GROUPS + 1), [], new Uint8Array()), /longer/i);
  assert.doesNotThrow(() => videoParcel('a.mp4', encoded(MAX_GROUPS), [], new Uint8Array()));
});

test('the length of a clip, as the native module tells it, is kept or refused', () => {
  const raw = (seconds: unknown) => ({ width: 96, height: 72, seconds, sps: [1], pps: [2], groups: [[[3]]] });
  assert.equal(asEncoded(raw(12.5)).seconds, 12.5);
  assert.equal(asEncoded({ ...raw(0), seconds: undefined }).seconds, 0, 'a native module that does not say has told nothing');
  for (const bad of [-1, NaN, Infinity, '3', null, {}]) assert.throws(() => asEncoded(raw(bad)), /not a video/i, String(bad));
});

test('what the native module hands back is taken as bytes, or refused', () => {
  const raw = (v: unknown) => ({ width: 96, height: 72, sps: v, pps: v, groups: [[v, v], [v]] });
  const want = Uint8Array.of(1, 2, 3);
  for (const form of [want, want.buffer.slice(0), [1, 2, 3], new Uint8Array([9, 1, 2, 3, 9]).subarray(1, 4)]) {
    const e = asEncoded(raw(form));
    assert.deepEqual(e.sps, want);
    assert.deepEqual(e.groups[0][1], want);
    assert.equal(e.groups.length, 2);
  }
  for (const bad of [null, 'abc', 7, [1, 300], [1.5], { length: 3 }, [-1]]) assert.throws(() => asEncoded(raw(bad)), /not a video/i, String(bad));
  for (const bad of [null, 7, 'x', {}, { ...raw(want), width: 0 }, { ...raw(want), height: 'a' }, { ...raw(want), groups: 'no' }, { ...raw(want), groups: [7] }])
    assert.throws(() => asEncoded(bad), /not a video/i);
});

import { clipSound } from '../src/lib/videoparcel.ts';

test('a clip\'s sound that was read is returned and nothing is noted', async () => {
  const noted: string[] = [];
  const pieces = [new Uint8Array([1, 2]), new Uint8Array([3])];
  assert.deepEqual(await clipSound(async () => pieces, r => noted.push(r)), pieces);
  assert.deepEqual(noted, []);
});

test('a clip\'s sound that could not be read is left out, and the reason is noted, on one line without commas', async () => {
  const noted: string[] = [];
  const got = await clipSound(async () => { throw new Error('This sound could not be read,\nOSStatus 1718449215'); }, r => noted.push(r));
  assert.deepEqual(got, []);
  assert.deepEqual(noted, ['This sound could not be read; OSStatus 1718449215']);
});

test('a reason that is not an error is noted too', async () => {
  const noted: string[] = [];
  await clipSound(async () => { throw 'plain'; }, r => noted.push(r));
  assert.deepEqual(noted, ['plain']);
});
