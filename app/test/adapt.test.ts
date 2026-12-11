import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Adapt, BINDING_MS, STEP_DOWN_MS, STEP_UP_MS, VOTE_MS, type Own } from '../src/lib/adapt.ts';
import { WORD, type Frame } from '../src/lib/feedback.ts';

const S = 1000;
const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (seed * 37 + i * 11 + 5) & 255);
const TRANSFER = bytes(4, 9);

const make = (o: Partial<Own> = {}) =>
  new Adapt({ transfer: TRANSFER, pieces: 400, loop: 60, greeted: () => true, shown: () => true, speed: { set: 5, min: 0 }, density: { set: 4, min: 0 }, ...o });
const bind = (who: number, handle: number, started = 0, o: Partial<Extract<Frame, { kind: 'bind' }>> = {}): Frame =>
  ({ kind: 'bind', transfer: TRANSFER, alias: bytes(2, who), handle, fresh: 7, started, ...o });
const word = (w: number, handle: number): Frame => ({ kind: 'word', handle, word: w });
const missed = (start: number, length: number, handle: number): Frame => ({ kind: 'missed', handle, start, length });

// A receiver "A" bound with the 16-bit handle 0xa301, and "B" with 0xb402: their words carry the first byte, 0xa3 and 0xb4.
const A = 0xa301, B = 0xb402, a = 0xa3, b = 0xb4;
const two = (o: Partial<Own> = {}) => { const x = make(o); assert.equal(x.hear(bind(1, A), 0), true); assert.equal(x.hear(bind(2, B), 0), true); return x; };

test('a bind is taken only for this broadcast, from a phone that greeted, that has read a code just shown', () => {
  const x = make();
  assert.equal(x.hear(bind(1, A), 0), true);
  assert.equal(make().hear(bind(1, A, 0, { transfer: bytes(4, 3) }), 0), false, 'another broadcast');
  assert.equal(make({ greeted: () => false }).hear(bind(1, A), 0), false, 'never greeted');
  assert.equal(make({ shown: () => false }).hear(bind(1, A), 0), false, 'no code of ours was just read');
  const y = make({ shown: () => false });
  y.hear(bind(1, A), 0);
  assert.equal(y.hear(word(WORD.SLOWER, a), 1 * S), false, 'a word from a handle that was never bound is dropped');
  assert.equal(y.level('speed'), 5);
});

test('slower and less dense each lower their own setting by one notch at once', () => {
  const x = make();
  x.hear(bind(1, A), 0);
  assert.equal(x.hear(word(WORD.SLOWER, a), 1 * S), true);
  assert.deepEqual([x.level('speed'), x.level('density')], [4, 4]);
  assert.equal(x.hear(word(WORD.LESS_DENSE, a), 2 * S), true);
  assert.deepEqual([x.level('speed'), x.level('density')], [4, 3]);
});

test('at most one step down every ten seconds for each setting; a held command goes through once the time is up, and only once', () => {
  const x = make();
  x.hear(bind(1, A), 0);
  x.hear(word(WORD.SLOWER, a), 1 * S);
  x.hear(word(WORD.SLOWER, a), 4 * S);
  assert.equal(x.level('speed'), 4);
  x.tick(9 * S);
  assert.equal(x.level('speed'), 4);
  x.tick(1 * S + STEP_DOWN_MS);
  assert.equal(x.level('speed'), 3);
  x.tick(30 * S);
  x.tick(40 * S);
  assert.equal(x.level('speed'), 3, 'one command, one step');
  assert.equal(STEP_DOWN_MS, 10 * S);
});

test('a command that was held and not applied within thirty seconds is dropped', () => {
  const x = make();
  x.hear(bind(1, A), 0);
  x.hear(word(WORD.SLOWER, a), 1 * S);
  x.hear(word(WORD.SLOWER, a), 2 * S);
  x.tick(2 * S + VOTE_MS + 1);
  assert.equal(x.level('speed'), 4);
  assert.equal(VOTE_MS, 30 * S);
});

test('never below the lowest notch', () => {
  const x = make({ speed: { set: 2, min: 1 } });
  x.hear(bind(1, A), 0);
  for (let i = 0; i < 6; i++) x.hear(word(WORD.SLOWER, a), (1 + i * 12) * S);
  assert.equal(x.level('speed'), 1);
});

test('a word with a handle that nobody bound is dropped, and a binding that was not kept up is forgotten', () => {
  const x = make();
  x.hear(bind(1, A), 0);
  assert.equal(x.hear(word(WORD.SLOWER, 0x55), 1 * S), false);
  assert.equal(x.hear(word(WORD.SLOWER, a), BINDING_MS + 1), false, 'a binding lives a couple of minutes');
  const y = make();
  y.hear(bind(1, A), 0);
  for (let t = 60; t <= 300; t += 60) assert.equal(y.hear(word(WORD.STILL_HERE, a), t * S), true, `${t}`);
  assert.equal(y.hear(word(WORD.SLOWER, a), 330 * S), true, 'still here keeps a binding fresh');
  assert.ok(BINDING_MS >= 120 * S && BINDING_MS <= 180 * S);
});

test('"still here" and a word of all zeros do nothing, and reserved words are left alone', () => {
  const x = make();
  x.hear(bind(1, A), 0);
  assert.equal(x.hear(word(WORD.STILL_HERE, a), 1 * S), true);
  assert.deepEqual([x.level('speed'), x.level('density')], [5, 4]);
  for (let w = 6; w <= 15; w++) assert.equal(x.hear(word(w, a), (2 + w) * S), false, `${w}`);
  assert.deepEqual([x.level('speed'), x.level('density')], [5, 4]);
});

test('faster and more dense go back up one notch at most once a minute, only toward what the user set, and need a command that is still fresh', () => {
  const x = make();
  x.hear(bind(1, A), 0);
  x.hear(word(WORD.SLOWER, a), 1 * S); // 4
  x.hear(word(WORD.FASTER, a), 20 * S); // too early, and it will be old by the time a minute has passed
  x.tick(1 * S + STEP_UP_MS);
  assert.equal(x.level('speed'), 4, 'the command had expired');
  x.hear(word(WORD.FASTER, a), 55 * S);
  x.tick(58 * S);
  assert.equal(x.level('speed'), 4, 'not yet a minute since the step down');
  x.tick(1 * S + STEP_UP_MS);
  assert.equal(x.level('speed'), 5);
  for (let t = 70; t < 400; t += 40) { x.hear(word(WORD.FASTER, a), t * S); x.tick(t * S); }
  assert.equal(x.level('speed'), 5, 'never past what the user set');
  assert.equal(STEP_UP_MS, 60 * S);
});

test('with several readers the worst one decides: while one asks for slower, another one asking for faster raises nothing', () => {
  const x = two();
  x.hear(word(WORD.SLOWER, a), 0);
  x.hear(word(WORD.FASTER, b), 40 * S);
  x.hear(word(WORD.SLOWER, a), 50 * S);
  assert.equal(x.level('speed'), 3);
  x.tick(60 * S);
  x.tick(75 * S);
  assert.equal(x.level('speed'), 3);
});

test('the user wins for a moment: moving a slider sets both what is asked for and what is sent, and nothing goes above it', () => {
  const x = make();
  x.hear(bind(1, A), 0);
  x.hear(word(WORD.SLOWER, a), 1 * S);
  x.setUser('speed', 5);
  assert.equal(x.level('speed'), 5);
  x.setUser('speed', 2);
  assert.equal(x.level('speed'), 2);
  for (let t = 100; t < 500; t += 40) { x.hear(word(WORD.FASTER, a), t * S); x.tick(t * S); }
  assert.equal(x.level('speed'), 2);
  x.setUser('density', 1);
  assert.equal(x.level('density'), 1);
});

test('two readers whose handles start with the same byte are not told apart, so the byte is ignored until one of them is gone', () => {
  const x = make();
  x.hear(bind(1, 0xa301), 0);
  x.hear(bind(2, 0xa377), 1 * S);
  assert.equal(x.hear(word(WORD.SLOWER, a), 2 * S), false);
  assert.equal(x.level('speed'), 5);
  x.hear(bind(2, 0xa377), 100 * S); // the second binds again; the first has gone quiet
  assert.equal(x.hear(word(WORD.SLOWER, a), 160 * S), true);
  assert.equal(x.level('speed'), 4);
});

test('a bind again from the same phone replaces its record: the old handle is dropped, the new one works', () => {
  const x = make();
  x.hear(bind(1, 0xa301), 0);
  x.hear(bind(1, 0xc905), 30 * S);
  assert.equal(x.hear(word(WORD.SLOWER, 0xa3), 31 * S), false);
  assert.equal(x.hear(word(WORD.SLOWER, 0xc9), 32 * S), true);
  assert.equal(x.readers(33 * S), 1);
});

test('a bind that is refused does not undo one that was good', () => {
  let shown = true;
  const x = make({ shown: () => shown });
  x.hear(bind(1, A), 0);
  shown = false;
  assert.equal(x.hear(bind(1, 0xc905), 30 * S), false);
  assert.equal(x.hear(word(WORD.SLOWER, a), 31 * S), true);
});

test('what a missed names goes first, oldest first, once; a range past the end is refused; the same range twice counts once', () => {
  const x = make();
  x.hear(bind(1, A), 0);
  assert.equal(x.hear(missed(10, 5, a), 1 * S), true);
  assert.equal(x.hear(missed(200, 20, a), 2 * S), true);
  assert.equal(x.hear(missed(10, 5, a), 3 * S), true);
  assert.equal(x.hear(missed(395, 6, a), 4 * S), false, '395 + 6 is past 400');
  assert.equal(x.hear(missed(0, 400, a), 5 * S), true, 'the whole broadcast is still inside it');
  assert.deepEqual(x.takeMissed(), [{ start: 10, length: 5 }, { start: 200, length: 20 }, { start: 0, length: 400 }]);
  assert.deepEqual(x.takeMissed(), []);
  assert.equal(x.hear(missed(5, 1, 0x77), 6 * S), false, 'a handle that nobody bound');
});

test('there is a bound on what a reader can ask for in a row', () => {
  const x = make({ pieces: 65535 });
  x.hear(bind(1, A), 0);
  for (let i = 0; i < 500; i++) x.hear(missed(i * 3, 2, a), (1 + i) * 10);
  assert.ok(x.takeMissed().length <= 64);
});

test('the point where a reader began makes the sender play from the start up to it, once for each reader, the latest joiner first', () => {
  const x = make();
  x.hear(bind(1, A, 100), 0);
  assert.deepEqual(x.takeReplay(), [100]);
  x.hear(bind(1, A, 100), 60 * S);
  assert.deepEqual(x.takeReplay(), [], 'the same bind again is not acted on again');
  x.hear(bind(2, B, 200), 61 * S);
  x.hear(bind(3, 0xc903, 50), 61 * S);
  assert.deepEqual(x.takeReplay(), [200, 50]);
  assert.deepEqual(x.takeReplay(), []);
});

test('a loop shorter than about twenty seconds, or a start at the very beginning, is not replayed', () => {
  const x = make({ loop: 15 });
  x.hear(bind(1, A, 200), 0);
  assert.deepEqual(x.takeReplay(), []);
  const y = make();
  y.hear(bind(1, A, 0), 0);
  assert.deepEqual(y.takeReplay(), []);
});

test('"all received" is noted for as long as the reader is bound', () => {
  const x = two();
  assert.equal(x.complete(1 * S), 0);
  x.hear(word(WORD.ALL_RECEIVED, a), 2 * S);
  assert.equal(x.complete(3 * S), 1);
  x.hear(word(WORD.ALL_RECEIVED, b), 4 * S);
  assert.equal(x.complete(5 * S), 2);
  assert.equal(x.readers(5 * S), 2);
  assert.equal(x.complete(BINDING_MS + 5 * S), 0, 'and not for ever');
  assert.equal(x.readers(BINDING_MS + 5 * S), 0);
});

test('a frame that is not for this broadcast changes nothing, whatever it asks', () => {
  const x = make();
  x.hear(bind(1, A), 0);
  const before = [x.level('speed'), x.level('density')];
  assert.equal(x.hear(bind(1, A, 0, { transfer: bytes(4, 77) }), 1 * S), false);
  assert.deepEqual([x.level('speed'), x.level('density')], before);
});

test('the phone a one-byte handle names can be told, so that its creature can be shown', () => {
  const x = two();
  assert.deepEqual(Array.from(x.who(a, 1 * S)!), Array.from(bytes(2, 1)));
  assert.deepEqual(Array.from(x.who(b, 1 * S)!), Array.from(bytes(2, 2)));
  assert.equal(x.who(0x55, 1 * S), null);
  assert.equal(x.who(a, BINDING_MS + 1), null, 'and not after it has gone quiet');
});
