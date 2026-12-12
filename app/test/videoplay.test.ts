import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeWindow, GROUP_MS, Player } from '../src/lib/videoplay.ts';

const parts = (n: number, have: number[]) => Array.from({ length: n }, (_, i) => (have.includes(i) ? new Uint8Array([i]) : undefined));
const item = (n: number, have: number[], first = 0) => ({ parts: parts(n, have), first });
const all = (n: number) => Array.from({ length: n }, (_, i) => i);

test('it starts at the first second that came into view, once there is enough in hand', () => {
  const p = new Player(6);
  const s = p.tick(0, item(4, all(4), 2), false);
  assert.equal(s.group, 2);
  assert.equal(s.entered, 2);
  assert.equal(s.frame, 0);
  assert.equal(s.waiting, false);
  assert.equal(p.tick(10, item(4, all(4), 2), false).entered, null, 'announced once');
});

test('it does not start on a lone second of a long clip that is arriving slowly', () => {
  const p = new Player(6);
  const s = p.tick(0, item(10, [3], 3), false);
  assert.equal(s.group, null);
  assert.equal(s.waiting, true);
});

test('the frames follow the clock, and the next second comes after 1.024 seconds', () => {
  const p = new Player(6), it = item(4, all(4));
  p.tick(0, it, false);
  assert.equal(p.tick(100, it, false).frame, 0);
  assert.equal(p.tick(172, it, false).frame, 1);
  assert.equal(p.tick(GROUP_MS - 1, it, false).frame, 5);
  const s = p.tick(GROUP_MS + 5, it, false);
  assert.equal(s.group, 1);
  assert.equal(s.entered, 1);
  assert.equal(s.frame, 0);
});

test('it goes round to the beginning when all is here', () => {
  const p = new Player(6), it = item(2, all(2));
  p.tick(0, it, false);
  p.tick(GROUP_MS, it, false);
  const s = p.tick(2 * GROUP_MS, it, false);
  assert.equal(s.group, 0);
  assert.equal(s.entered, 0);
});

test('it holds the last picture when the next second is missing, and goes on when it arrives', () => {
  const p = new Player(6);
  p.tick(0, item(4, [0, 1, 3]), false);
  let s = p.tick(GROUP_MS + 1, item(4, [0, 1, 3]), false);
  assert.equal(s.group, 1);
  s = p.tick(2 * GROUP_MS + 50, item(4, [0, 1, 3]), false);
  assert.equal(s.group, 1);
  assert.equal(s.frame, 5, 'the last picture stays');
  assert.equal(s.waiting, true);
  s = p.tick(2 * GROUP_MS + 400, item(4, all(4)), false);
  assert.equal(s.group, 2);
  assert.equal(s.entered, 2);
  assert.equal(s.waiting, false);
  assert.equal(p.tick(2 * GROUP_MS + 400 + 172, item(4, all(4)), false).frame, 1, 'its own clock starts when it arrived');
});

test('a short hole is left out after 2 seconds, a long one is waited for', () => {
  const p = new Player(6), it = item(8, [0, 1, 4, 5, 6, 7]);
  p.tick(0, it, false);
  p.tick(GROUP_MS, it, false);                 // second 1
  assert.equal(p.tick(2 * GROUP_MS, it, false).waiting, true);   // 2 and 3 missing
  assert.equal(p.tick(2 * GROUP_MS + 1900, it, false).group, 1);
  const s = p.tick(2 * GROUP_MS + 2100, it, false);
  assert.equal(s.group, 4);
  assert.equal(s.entered, 4);
  const q = new Player(6), far = item(8, [0, 1, 6, 7]);
  q.tick(0, far, false); q.tick(GROUP_MS, far, false);
  assert.equal(q.tick(2 * GROUP_MS + 9000, far, false).group, 1, 'four missing is not short');
});

test('while held the clock stands still', () => {
  const p = new Player(6), it = item(4, all(4));
  p.tick(0, it, false);
  p.tick(300, it, false);
  p.tick(500, it, true);
  p.tick(5000, it, true);
  const s = p.tick(5200, it, false);
  assert.equal(s.group, 0);
  assert.equal(s.frame, Math.floor(500 / (GROUP_MS / 6)), '300 ms before the hold and 200 after have played');
});

test('a jump goes to that second at once', () => {
  const p = new Player(6), it = item(6, all(6));
  p.tick(0, it, false);
  const s = p.jump(4, 300);
  assert.equal(s.group, 4);
  assert.equal(s.entered, 4);
  assert.equal(p.tick(300 + 172, it, false).frame, 1);
});

test('it decodes the second on the screen and the ones after it that are here, going round the end', () => {
  const p = parts(6, [0, 1, 3, 4, 5]);
  assert.deepEqual(decodeWindow(p, 1, 2), [1, 3], 'seconds 1 to 3 are looked at, and 2 is not here');
  assert.deepEqual(decodeWindow(p, 4, 2), [4, 5, 0]);
  assert.deepEqual(decodeWindow(p, 2, 0), [], 'the second itself, if it is not here, is nothing');
  assert.deepEqual(decodeWindow(p, 5, 0), [5]);
  assert.deepEqual(decodeWindow([], 0, 2), []);
});
