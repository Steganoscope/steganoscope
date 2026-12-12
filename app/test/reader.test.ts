import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Reader, codeOf, COMMAND_GAP_MS, WINDOW_MS } from '../src/lib/reader.ts';
import { WORD } from '../src/lib/feedback.ts';

const S = 1000;

// Feeds `n` codes of one unit, one every `dt` ms from `t0`, seeds counting up one symbol at a time; `lose(i)` says a code was not read.
// Returns the time after the last, and the commands that came out (asked for after each code, as the screen does).
function run(r: Reader, t0: number, n: number, dt: number, lose: (i: number) => boolean = () => false, o: { unit?: number; first?: number; symbols?: number } = {}) {
  const out: { t: number; c: NonNullable<ReturnType<Reader['next']>> }[] = [];
  const symbols = o.symbols ?? 1;
  for (let i = 0; i < n; i++) {
    const t = t0 + i * dt;
    if (!lose(i)) {
      r.scan(t, { unit: o.unit ?? 0, seed: (o.first ?? 0) + i * symbols, symbols });
      const c = r.next(t);
      if (c) out.push({ t, c });
    }
  }
  return { end: t0 + n * dt, out };
}
const words = (x: { c: { kind: string; word?: number } }[]) => x.map(v => (v.c.kind === 'word' ? v.c.word : 'missed'));

test('a code string is read for its unit, its first symbol and how many symbols it carries', () => {
  // protocol / transfer / unit / unit length / seed / base45 symbols. 250 bytes make three blocks of 84; a code of 168 bytes is 252 characters.
  const payload = 'A'.repeat(252);
  assert.deepEqual(codeOf(`STG800C8F/abcd1234/3/250/42/${payload}`), { id: 'abcd1234', unit: 3, seed: 42, symbols: 2 });
  assert.equal(codeOf('hello'), null);
  assert.equal(codeOf(`STG800C8F/abcd1234/x/250/42/${payload}`), null);
  assert.equal(codeOf(`STG800C8F/abcd1234/3/0/42/${payload}`), null);
  assert.equal(codeOf(`STG800C8F/abcd1234/3/250/42/`), null);
});

test('reading everything, or losing the odd code, says nothing', () => {
  const r = new Reader();
  assert.deepEqual(run(r, 0, 200, 100).out, []);
  const q = new Reader();
  assert.deepEqual(run(q, 0, 200, 100, i => i % 9 === 4).out, [], 'one in nine lost');
});

test('reading far fewer codes than were sent, for a few seconds, asks for slower; one command, not one for every code', () => {
  const r = new Reader();
  const { out } = run(r, 0, 120, 100, i => i % 2 === 0); // every other code lost, 12 s
  assert.equal(out[0].c.kind === 'word' && out[0].c.word, WORD.SLOWER);
  assert.ok(out[0].t >= WINDOW_MS - 1 && out[0].t <= 8 * S, `${out[0].t}`);
  assert.ok(out.length <= 2, `${words(out)}`);
  assert.ok(out.every((v, i) => i === 0 || v.t - out[i - 1].t >= COMMAND_GAP_MS), 'at most one command in ten seconds');
  assert.equal(COMMAND_GAP_MS, 10 * S);
});

test('when the problem remains after it was slowed, the next command is less dense, then slower again, one after the other', () => {
  const r = new Reader();
  const { out } = run(r, 0, 800, 100, i => i % 2 === 0); // 80 s of poor reading
  const w = words(out);
  assert.deepEqual(w.slice(0, 4), [WORD.SLOWER, WORD.LESS_DENSE, WORD.SLOWER, WORD.LESS_DENSE]);
  assert.ok(out.every((v, i) => i === 0 || v.t - out[i - 1].t >= COMMAND_GAP_MS));
});

test('once reading is good again, nothing more is asked for', () => {
  const r = new Reader();
  const first = run(r, 0, 100, 100, i => i % 2 === 0);
  const later = run(r, first.end, 600, 100);
  assert.equal(first.out.length >= 1, true);
  assert.deepEqual(later.out, []);
});

test('the code leaving the view is not a reason to slow down: no codes means no commands', () => {
  const r = new Reader();
  run(r, 0, 50, 100);
  assert.equal(r.next(20 * S), null);
  const back = run(r, 30 * S, 100, 100);
  assert.deepEqual(back.out, [], 'and the long gap is not counted as codes lost');
});

test('codes that carry several symbols are counted in codes: a step of two symbols is not a loss', () => {
  const r = new Reader();
  assert.deepEqual(run(r, 0, 200, 100, () => false, { symbols: 3 }).out, []);
  const q = new Reader();
  assert.equal(run(q, 0, 120, 100, i => i % 2 === 0, { symbols: 3 }).out.length >= 1, true);
});

test('what was lost is counted for each unit separately', () => {
  const r = new Reader();
  // two units alternate and none is lost: the seeds of each unit are not far apart because of the other
  const out: unknown[] = [];
  for (let i = 0; i < 200; i++) { const u = i % 2; r.scan(i * 100, { unit: u, seed: Math.floor(i / 2), symbols: 1 }); const c = r.next(i * 100); if (c) out.push(c); }
  assert.deepEqual(out, []);
});

test('a code that repeats or goes back, as the loop starts again, is not a loss', () => {
  const r = new Reader();
  let all: unknown[] = [];
  for (let round = 0; round < 6; round++) all = all.concat(run(r, round * 12 * S, 100, 100).out);
  assert.deepEqual(all, []);
});

test('the pieces that are still missing after a whole round are named, the first stretch first, one command at a time', () => {
  const r = new Reader();
  const have = Array.from({ length: 30 }, (_, i) => i < 5 || i > 12);
  r.progress(0, have, 20);
  assert.equal(r.next(1 * S), null, 'not yet a round');
  r.progress(11 * S, have, 3); // the sender is back near the start: a round has gone by
  const c1 = r.next(12 * S);
  assert.deepEqual(c1, { kind: 'missed', start: 5, length: 8 });
  assert.equal(r.next(13 * S), null, 'not within ten seconds');
  assert.equal(r.next(23 * S), null, 'and the same stretch is not named again in the same round');
  r.progress(40 * S, have, 2); // another round, still missing
  assert.deepEqual(r.next(41 * S), { kind: 'missed', start: 5, length: 8 });
});

test('several gaps are named one after the other, each once a round, the first one first', () => {
  const r = new Reader();
  const have = Array.from({ length: 40 }, (_, i) => !(i >= 4 && i <= 6) && !(i >= 20 && i <= 21));
  r.progress(0, have, 30);
  r.progress(5 * S, have, 1);
  assert.deepEqual(r.next(6 * S), { kind: 'missed', start: 4, length: 3 });
  assert.deepEqual(r.next(17 * S), { kind: 'missed', start: 20, length: 2 });
  assert.equal(r.next(30 * S), null);
});

test('a stretch longer than 255 pieces is named in parts of 255', () => {
  const r = new Reader();
  const have = Array.from({ length: 700 }, (_, i) => i >= 600);
  r.progress(0, have, 650);
  r.progress(5 * S, have, 10);
  assert.deepEqual(r.next(6 * S), { kind: 'missed', start: 0, length: 255 });
  assert.deepEqual(r.next(17 * S), { kind: 'missed', start: 255, length: 255 });
});

test('when everything is here it says so once, and nothing after that', () => {
  const r = new Reader();
  r.progress(0, [true, true, false], 2);
  assert.equal(r.next(1 * S), null);
  r.progress(2 * S, [true, true, true], 2);
  assert.deepEqual(r.next(3 * S), { kind: 'word', word: WORD.ALL_RECEIVED });
  assert.equal(r.next(20 * S), null);
  r.progress(30 * S, [true, true, true], 1);
  assert.equal(r.next(40 * S), null);
});

test('a phone that hears another say the same stays quiet for that round', () => {
  const r = new Reader();
  r.heard(WORD.SLOWER, 2 * S);
  const { out } = run(r, 0, 120, 100, i => i % 2 === 0);
  assert.ok(out.length === 0 || out[0].t >= 2 * S + COMMAND_GAP_MS - 1, `${out[0]?.t}`);
  const q = new Reader();
  q.heard(WORD.LESS_DENSE, 2 * S);
  assert.equal(run(q, 0, 80, 100, i => i % 2 === 0).out[0].c.kind, 'word');
});

test('a command is asked for once and not again until it is given: next() without anything new gives nothing', () => {
  const r = new Reader();
  const { end, out } = run(r, 0, 60, 100, i => i % 2 === 0);
  assert.equal(out.length, 1);
  assert.equal(r.next(end), null);
});
