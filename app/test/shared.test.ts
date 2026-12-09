import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkShowable, isPhoto, readShared } from '../src/lib/shared.ts';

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

test('only what the other phone can show may be broadcast', () => {
  for (const mime of ['image/heic', 'video/mp4', 'audio/mpeg', 'text/plain']) checkShowable('x', mime);
  for (const mime of ['application/pdf', 'application/octet-stream', 'text/html']) assert.throws(() => checkShowable('report', mime), /report cannot be shown/);
});

test('still pictures are shrunk before broadcast, moving ones are not', () => {
  for (const mime of ['image/jpeg', 'image/png', 'image/heic']) assert.ok(isPhoto(mime), mime);
  for (const mime of ['image/gif', 'image/webp', 'video/mp4', 'text/plain']) assert.ok(!isPhoto(mime), mime);
});
