import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vouched, type Phone, type Signing } from '../src/lib/signing.ts';

const bytes = (n: number, fill: number) => new Uint8Array(n).fill(fill);
function signing() {
  const calls: [Uint8Array, Uint8Array][] = [];
  const s: Signing = { message: () => bytes(10, 7), vouch: (sender, certificate) => { calls.push([sender, certificate]); } };
  return { s, calls };
}
const phone = (over: Partial<Phone> = {}): Phone => ({ publicKey: async () => bytes(33, 2), sign: async () => bytes(64, 4), ...over });

test('the phone signs what the transfer needs signed, and the transfer is told the phone key and the signature', async () => {
  const { s, calls } = signing();
  let signed: Uint8Array | null = null;
  const got = await vouched(() => s, phone({ sign: async m => { signed = m; return bytes(64, 4); } }));
  assert.equal(got, s);
  assert.deepEqual(signed, bytes(10, 7));
  assert.deepEqual(calls, [[bytes(33, 2), bytes(64, 4)]]);
});

test('with no keys module the transfer is not signed, and no signing is even started', async () => {
  let made = 0;
  assert.equal(await vouched(() => { made++; return signing().s; }, null), null);
  assert.equal(made, 0);
});

test('a phone without secure hardware, or whose key refuses, sends unsigned, and nothing is half-signed', async () => {
  for (const over of [
    { publicKey: async () => { throw new Error('no hardware'); } },
    { sign: async () => { throw new Error('refused'); } },
    { publicKey: async () => bytes(5, 1) },
    { sign: async () => bytes(63, 1) },
  ]) {
    const { s, calls } = signing();
    assert.equal(await vouched(() => s, phone(over)), null);
    assert.equal(calls.length, 0);
  }
});

test('a key made by the phone but a signing that cannot be made also falls back to unsigned', async () => {
  assert.equal(await vouched(() => { throw new Error('engine'); }, phone()), null);
});

test('a fall back to unsigned says why, in one line a log can hold', async () => {
  const why: string[] = [];
  await vouched(() => signing().s, null, r => why.push(r));
  await vouched(() => signing().s, phone({ publicKey: async () => { throw new Error('This device has no\nSecure Enclave, so it cannot, sign'); } }), r => why.push(r));
  await vouched(() => signing().s, phone({ sign: async () => bytes(63, 1) }), r => why.push(r));
  await vouched(() => { throw new Error('x'.repeat(500)); }, phone(), r => why.push(r));
  assert.deepEqual(why.slice(0, 3), ['no keys module', 'This device has no Secure Enclave so it cannot sign', 'wrong size']);
  assert.ok(why[3].length <= 80 && !/[,\n]/.test(why[3]));
});

test('nothing is said when the transfer is signed', async () => {
  const why: string[] = [];
  assert.ok(await vouched(() => signing().s, phone(), r => why.push(r)));
  assert.deepEqual(why, []);
});
