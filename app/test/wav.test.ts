import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wavOf } from '../src/lib/wav.ts';

test('samples are wrapped as a WAV file: 16-bit mono, at the rate given, with the samples after a 44-byte header', () => {
  const pcm = Uint8Array.from({ length: 10 }, (_, i) => i);
  const wav = wavOf(pcm, 48000), v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const text = (at: number, n: number) => String.fromCharCode(...wav.slice(at, at + n));
  assert.equal(wav.length, 44 + 10);
  assert.equal(text(0, 4), 'RIFF'); assert.equal(text(8, 4), 'WAVE'); assert.equal(text(12, 4), 'fmt '); assert.equal(text(36, 4), 'data');
  assert.equal(v.getUint32(4, true), 36 + 10);
  assert.equal(v.getUint16(20, true), 1); // PCM
  assert.equal(v.getUint16(22, true), 1); // mono
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(v.getUint32(28, true), 96000); // bytes a second
  assert.equal(v.getUint16(34, true), 16);
  assert.equal(v.getUint32(40, true), 10);
  assert.deepEqual(Array.from(wav.slice(44)), Array.from(pcm));
});
