import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FINGERPRINT_BYTES, fingerprintOf, sha256 } from '../src/lib/fingerprint.ts';

const key = (seed: number) => Uint8Array.from({ length: 33 }, (_, i) => (seed * 31 + i * 7 + (i === 0 ? 2 : 0)) & 255);

test('sha256 gives what the platform gives, at every length that crosses a block edge', () => {
  for (const n of [0, 1, 3, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000]) {
    const data = Uint8Array.from({ length: n }, (_, i) => (i * 131 + n) & 255);
    assert.deepEqual(Buffer.from(sha256(data)).toString('hex'), createHash('sha256').update(data).digest('hex'), `${n} bytes`);
  }
});

test('a fingerprint is the first eight bytes of the hash of the key under a label, so that it is not a hash anything else makes', () => {
  assert.equal(FINGERPRINT_BYTES, 8);
  const k = key(3);
  const want = createHash('sha256').update('steganoscope fingerprint\0').update(k).digest().subarray(0, 8);
  assert.deepEqual(Buffer.from(fingerprintOf(k)), want);
});

test('the same key always has the same fingerprint and other keys, in all likelihood, other ones', () => {
  const seen = new Set<string>();
  for (let s = 0; s < 200; s++) seen.add(Buffer.from(fingerprintOf(key(s))).toString('hex'));
  assert.equal(seen.size, 200);
  assert.deepEqual(fingerprintOf(key(9)), fingerprintOf(key(9)));
});

test('a change anywhere in the key changes the fingerprint', () => {
  const k = key(4), base = Buffer.from(fingerprintOf(k)).toString('hex');
  for (let i = 0; i < k.length; i++) {
    const other = k.slice(); other[i] ^= 1;
    assert.notEqual(Buffer.from(fingerprintOf(other)).toString('hex'), base, `byte ${i}`);
  }
});

test('only a key of the size the phones make has a fingerprint', () => {
  for (const bad of [0, 1, 8, 32, 34, 65]) assert.throws(() => fingerprintOf(new Uint8Array(bad)), /key/, `${bad}`);
});
