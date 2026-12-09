import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Content, StreamReceiver } from '../src/lib/engine.ts';
import { Reception } from '../src/lib/receive.ts';

// A stand-in for the native engine, which Node cannot load. It is not a fountain code: the "frame" of
// a file named beforehand adds one of two blocks, and the second completes it.
function standIn(files: Record<string, Content | string>) {
  const seen = new Map<string, number>(), held = new Map<string, number>();
  const rx: StreamReceiver = {
    push(id) {
      if (!(id in files) || (held.get(id) ?? 0) > 0) return null;
      const rank = (seen.get(id) ?? 0) + 1;
      seen.set(id, rank);
      if (rank > 1) held.set(id, Infinity);
      return { id, n: 2, len: 10, rank, ...(rank > 1 && { ready: true }) };
    },
    finish: async id => {
      const f = files[id];
      return typeof f === 'string' ? { error: f } : { file: f };
    },
    hold: (id, ms) => { held.set(id, ms); seen.delete(id); },
  };
  return { rx, held };
}

const settle = () => new Promise(r => setImmediate(r));
const file = (name: string): Content => ({ name, mime: 'text/plain', bytes: new TextEncoder().encode(name) });

test('progress, then the file; other codes are ignored', async () => {
  const reception = new Reception(standIn({ a: file('a.txt') }).rx), kinds: string[] = [];
  reception.changed = s => kinds.push(s.kind);
  assert.equal(reception.scan('HTTPS://EXAMPLE.ORG'), null);
  reception.scan('a');
  reception.scan('a');
  assert.equal(reception.scan('a'), null, 'nothing is taken while assembling');
  await settle();
  assert.deepEqual(kinds, ['progress', 'progress', 'received']);
  assert.ok(reception.shown.kind === 'received' && reception.shown.file.name === 'a.txt');
});

test('what cannot be opened says why', async () => {
  const reception = new Reception(standIn({ a: 'sealed with a key this build does not have' }).rx);
  reception.scan('a');
  reception.scan('a');
  await settle();
  assert.ok(reception.shown.kind === 'error' && /does not have/.test(reception.shown.message));
});

test('dismissed or replaced, a broadcast can be received again', async () => {
  const { rx, held } = standIn({ a: file('a'), b: file('b') }), reception = new Reception(rx);
  const receive = async (id: string) => { reception.scan(id); reception.scan(id); await settle(); };
  await receive('a');
  reception.dismiss();
  assert.equal(reception.shown.kind, 'waiting');
  assert.equal(held.get('a'), 3000, 'not at once, while the sender is still in view');
  held.set('a', 0);
  await receive('a');
  reception.scan('b');
  assert.equal(reception.shown.kind, 'progress');
  assert.equal(held.get('a'), 0);
});
