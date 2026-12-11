import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certificateMessage, vouchOf, type Verify } from '../src/lib/vouch.ts';
import type { Header } from '../src/lib/engine.ts';

const bytes = (n: number, fill: number) => new Uint8Array(n).fill(fill);
const header = (over: Partial<Header> = {}): Header => ({
  name: 'a.txt', mime: 'text/plain', segments: 0, width: 0, height: 0, levels: '', wave: new Uint8Array(0), content: new Uint8Array(0),
  sender: new Uint8Array(0), key: new Uint8Array(0), certificate: new Uint8Array(0), ...over,
});
const signed = (over: Partial<Header> = {}) => header({ sender: bytes(33, 2), key: bytes(32, 3), certificate: bytes(64, 4), ...over });
const ID = '0102030405060708';

test('the message the sender key vouches with is the label, the transfer and the transfer key', () => {
  const m = certificateMessage(ID, bytes(32, 0x42));
  const label = new TextEncoder().encode('steganoscope certificate');
  assert.equal(m.length, label.length + 8 + 32);
  assert.deepEqual(m.slice(0, label.length), label);
  assert.deepEqual([...m.slice(label.length, label.length + 8)], [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(m.slice(label.length + 8), bytes(32, 0x42));
});

test('a transfer id that is not 16 hex digits has no message', () => {
  for (const id of ['', '01', '0102030405060708FF', 'zz02030405060708', '0102030405060 08']) assert.equal(certificateMessage(id, bytes(32, 1)), null, id);
  assert.equal(certificateMessage(ID, bytes(31, 1)), null);
  assert.ok(certificateMessage('abcdef0123456789', bytes(32, 1)), 'lower case is fine');
});

test('a header with no sender is not signed, and nothing is asked of the keys', async () => {
  let asked = 0;
  const verify: Verify = async () => { asked++; return true; };
  assert.deepEqual(await vouchOf(ID, header(), verify), { signed: false });
  assert.equal(asked, 0);
});

test('a proof that checks is signed, and names the sender key', async () => {
  let got: [Uint8Array, Uint8Array, Uint8Array] | null = null;
  const verify: Verify = async (k, m, s) => { got = [k, m, s]; return true; };
  const v = await vouchOf(ID, signed(), verify);
  assert.deepEqual(v, { signed: true, sender: bytes(33, 2) });
  assert.deepEqual(got![0], bytes(33, 2));
  assert.deepEqual(got![1], certificateMessage(ID, bytes(32, 3)));
  assert.deepEqual(got![2], bytes(64, 4));
});

test('a proof that does not check, throws, or has nothing to check it is not signed', async () => {
  assert.deepEqual(await vouchOf(ID, signed(), async () => false), { signed: false });
  assert.deepEqual(await vouchOf(ID, signed(), async () => { throw new Error('boom'); }), { signed: false });
  assert.deepEqual(await vouchOf(ID, signed(), null), { signed: false }, 'a phone whose build has no key module cannot check');
});

test('fields of the wrong size are not signed, and are not offered to the keys', async () => {
  let asked = 0;
  const verify: Verify = async () => { asked++; return true; };
  for (const over of [
    { sender: bytes(32, 2) }, { sender: bytes(66, 2) }, { key: bytes(31, 3) }, { key: new Uint8Array(0) },
    { certificate: bytes(63, 4) }, { certificate: bytes(72, 4) }, { sender: new Uint8Array(0) },
  ]) assert.deepEqual(await vouchOf(ID, signed(over), verify), { signed: false });
  assert.equal(asked, 0);
});

test('an uncompressed sender key of 65 bytes is accepted', async () => {
  const v = await vouchOf(ID, signed({ sender: bytes(65, 4) }), async () => true);
  assert.deepEqual(v, { signed: true, sender: bytes(65, 4) });
});
