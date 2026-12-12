import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Arrival, Header, StreamReceiver } from '../src/lib/engine.ts';
import { complete, Reception } from '../src/lib/receive.ts';

// A stand-in for the native engine, which Node cannot load. A "code" is "<id> <unit>": unit 0 brings
// the header of a broadcast of three segments, or the whole of one called "short".
function standIn() {
  let forgotten = 0;
  const rx: StreamReceiver = {
    push(raw) {
      const [id, n] = raw.split(' '), unit = Number(n);
      if (!n) return null;
      const header: Header = { name: id, mime: 'text/plain', segments: id === 'short' ? 0 : id === 'ladder' ? 6 : 3, width: 0, height: 0, levels: id === 'ladder' ? 'kbps:8,16' : "",
        wave: new Uint8Array(0), content: new Uint8Array(id === 'short' ? [9] : []) };
      const base = { id, unit };
      if (id === 'bad') return { ...base, status: 'failed', error: 'a key this build does not have' } satisfies Arrival;
      return unit === 0 ? { ...base, status: 'opened', header } : { ...base, status: 'opened', data: new Uint8Array([unit]) };
    },
    forget: () => { forgotten++; },
  };
  return { rx, forgotten: () => forgotten };
}

const item = (r: Reception) => (assert.ok(r.shown.kind === 'content'), r.shown.item);

test('segments are collected as they come, also before the header', () => {
  const reception = new Reception(standIn().rx);
  assert.equal(reception.scan('HTTPS://EXAMPLE.ORG'), null);
  reception.scan('a 2');
  assert.equal(reception.shown.kind, 'waiting', 'nothing to show until the header says what it is');
  reception.scan('a 0');
  assert.deepEqual([item(reception).got, item(reception).first, item(reception).latest], [1, 1, 1]);
  reception.scan('a 3');
  reception.scan('a 3');
  assert.deepEqual([item(reception).got, item(reception).latest, complete(item(reception))], [2, 2, false]);
  const before = item(reception);
  reception.scan('a 1');
  assert.notEqual(item(reception), before, 'a new object, so that the screen redraws');
  assert.ok(complete(item(reception)));
  assert.deepEqual(item(reception).parts.map(p => p![0]), [1, 2, 3]);
});

test('short content is there with the header; another broadcast replaces it', () => {
  const reception = new Reception(standIn().rx);
  reception.scan('short 0');
  assert.ok(complete(item(reception)) && item(reception).parts[0]![0] === 9);
  reception.scan('a 0');
  assert.equal(item(reception).id, 'a');
  assert.equal(item(reception).got, 0);
});

test('what cannot be opened says why', () => {
  const reception = new Reception(standIn().rx);
  reception.scan('bad 0');
  assert.ok(reception.shown.kind === 'error' && /does not have/.test(reception.shown.message));
});

test('dismissed, a broadcast still in view is received again from the start', () => {
  const { rx, forgotten } = standIn(), reception = new Reception(rx);
  reception.scan('short 0', 0);
  reception.dismiss();
  assert.equal(forgotten(), 1);
  assert.equal(reception.shown.kind, 'waiting');
  reception.scan('short 0', 100);
  assert.equal(item(reception).id, 'short');
});

test('of sound in rungs, where the lowest rung came in is kept, for starting there', () => {
  const reception = new Reception(standIn().rx);
  reception.scan('ladder 0');
  assert.equal(item(reception).low, undefined, 'none of the lowest rung yet');
  reception.scan('ladder 5'); // segment 4, of the second rung (segments 3 to 5)
  assert.equal(item(reception).low, undefined);
  reception.scan('ladder 2'); // segment 1, of the first
  reception.scan('ladder 3'); // segment 2, the first again
  assert.equal(item(reception).low, 1, 'the first of the lowest rung to arrive, not the first of all');
  assert.equal(item(reception).first, 4);
});

test('dropped content can be brought back, with what had arrived', () => {
  const { rx, forgotten } = standIn(), reception = new Reception(rx);
  reception.scan('a 0');
  reception.scan('a 2');
  assert.equal(reception.canUndo, false, 'nothing dropped yet');
  const had = item(reception);
  reception.dismiss();
  assert.equal(reception.shown.kind, 'waiting');
  assert.equal(reception.canUndo, true);
  assert.equal(reception.undo(), true);
  assert.equal(item(reception), had, 'the very same item, parts and all');
  assert.equal(reception.canUndo, false, 'only once');
  assert.equal(forgotten(), 1, 'the engine forgot it when it was dropped');
});

test('after bringing it back, the same broadcast goes on from where it was, not from nothing', () => {
  const reception = new Reception(standIn().rx);
  reception.scan('a 0');
  reception.scan('a 2');
  reception.dismiss();
  reception.undo();
  reception.scan('a 0'); // the engine forgot the broadcast, so it opens it again
  reception.scan('a 3');
  assert.deepEqual(item(reception).parts.map(p => p?.[0]), [undefined, 2, 3]);
  assert.equal(item(reception).got, 2);
});

test('what is dropped cannot be brought back once something else is shown, or the time is up', () => {
  const reception = new Reception(standIn().rx);
  reception.scan('a 0');
  reception.dismiss();
  reception.scan('b 0');
  assert.equal(reception.canUndo, false, 'another broadcast took its place');
  assert.equal(reception.undo(), false);
  assert.equal(item(reception).id, 'b');
  reception.dismiss();
  reception.drop();
  assert.equal(reception.canUndo, false, 'the time is up');
  assert.equal(reception.undo(), false);
  assert.equal(reception.shown.kind, 'waiting');
});

test('nothing shown, nothing to bring back', () => {
  const reception = new Reception(standIn().rx);
  reception.dismiss();
  assert.equal(reception.canUndo, false);
  assert.equal(reception.undo(), false);
});
