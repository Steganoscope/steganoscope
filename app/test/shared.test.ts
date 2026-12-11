import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textual } from '../src/lib/detect.ts';
import { FILES, checkSendable, isPhoto, pickerOptions, readShared } from '../src/lib/shared.ts';
import { MAX_GROUPS } from '../src/lib/videoparcel.ts';

const bytes = (n: number) => async () => new Uint8Array(n).fill(7);
const fails = (why: string) => async (): Promise<Uint8Array> => { throw new Error(why); };

test('uses the first reader that returns the whole file', async () => {
  assert.equal((await readShared(5, [bytes(5), bytes(9)])).length, 5);
});

test('falls back when a reader returns nothing, or throws', async () => {
  assert.equal((await readShared(5, [bytes(0), bytes(5)])).length, 5);
  assert.equal((await readShared(null, [fails('denied'), bytes(3)])).length, 3);
});

test('a short read is not accepted when the size is known', async () => {
  await assert.rejects(readShared(10, [bytes(4)]), /4 bytes came through of 10/);
});

test('an empty file is an error that keeps the underlying reason', async () => {
  await assert.rejects(readShared(5, [bytes(0), fails('permission denied')]), /came through empty; permission denied/);
  await assert.rejects(readShared(null, []), /nothing to read/);
});

test('only pictures, audio and text may be broadcast', () => {
  for (const mime of ['image/jpeg', 'image/gif', 'audio/mpeg', 'audio/mp4', 'video/mp4', 'video/quicktime', 'text/plain', 'text/plain;charset=utf-8', 'text/html', 'text/csv', 'application/json']) checkSendable('x', mime);
  for (const mime of ['application/octet-stream', 'application/zip']) assert.throws(() => checkSendable('report', mime), /report is not a picture, audio, video, text or document/);
});

test('a file with a text name is text, whatever type the phone gave it', () => {
  for (const [name, mime] of [['tool.py', 'application/octet-stream'], ['app.ts', 'video/mp2t'], ['run.sh', 'application/x-sh'], ['data.json', 'application/json'], ['page.html', 'application/octet-stream']])
    assert.ok(textual(name, mime), name);
  for (const [name, mime] of [['movie.mp4', 'video/mp4'], ['a.zip', 'application/zip'], ['noname', 'application/octet-stream'], ['x.exe', 'application/octet-stream']])
    assert.ok(!textual(name, mime), name);
  checkSendable('app.ts', 'video/mp2t');
  checkSendable('movie.ts', 'video/mp4'); // a video named like code is sent as a video: what it says it is
  assert.throws(() => checkSendable('movie.bin', 'application/octet-stream'), /not a picture, audio, video, text or document/);
});

test('documents may be broadcast: PDF, DOC and DOCX, by their type or, when it says too little, by their name', () => {
  for (const [name, mime] of [['a.pdf', 'application/pdf'], ['a.doc', 'application/msword'], ['a.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], ['a.pdf', 'application/octet-stream'], ['a.docx', '']])
    assert.doesNotThrow(() => checkSendable(name, mime), name);
  for (const type of ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) assert.ok(FILES.includes(type), type);
  assert.throws(() => checkSendable('a.zip', 'application/octet-stream'), /document/);
});

test('still pictures are saved anew before broadcast, moving ones are not', () => {
  for (const mime of ['image/jpeg', 'image/png', 'image/heic']) assert.ok(isPhoto(mime), mime);
  for (const mime of ['image/gif', 'image/webp', 'audio/mpeg', 'text/plain']) assert.ok(!isPhoto(mime), mime);
});

test('the file picker offers the types YAML, TOML and XML files go by, and they are sendable', () => {
  for (const type of ['application/xml', 'application/yaml', 'application/x-yaml', 'application/toml']) {
    assert.ok(FILES.includes(type), type);
    assert.doesNotThrow(() => checkSendable('x', type), type);
  }
  assert.doesNotThrow(() => checkSendable('ci.yml', 'application/octet-stream'));
  assert.throws(() => checkSendable('x.bin', 'application/octet-stream'));
});

test('the camera offers photo and video, and records no more than a clip may hold; the library offers both', () => {
  const camera = pickerOptions(true), library = pickerOptions(false);
  assert.deepEqual([...camera.mediaTypes].sort(), ['images', 'videos']);
  assert.deepEqual([...library.mediaTypes].sort(), ['images', 'videos']);
  assert.ok(camera.videoMaxDuration > 0 && camera.videoMaxDuration * 1000 <= MAX_GROUPS * 1024, 'a recording fits the longest clip');
  assert.equal(camera.quality, 1);
});
