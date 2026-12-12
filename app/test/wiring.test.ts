import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Recent, KEEP_MS } from '../src/lib/recent.ts';
import { Scans, FRESH_MS } from '../src/lib/scans.ts';
import { Reader, transferOf } from '../src/lib/reader.ts';
import { shareEars } from '../src/lib/sharedears.ts';
import { emptyRoster, greetedBy, hear } from '../src/lib/greeters.ts';
import { fingerprintOf } from '../src/lib/fingerprint.ts';
import type { Ears } from '../src/lib/hello.ts';

const ID = '0123456789abcdef'; // 8 bytes, as a broadcast's identifier is written in a code
const code = (seed: number, unit = 0, id = ID) => `STG800C8F/${id}/${unit}/250/${seed}/${'A'.repeat(252)}`;

test('the identifier of a broadcast gives its first four bytes; anything else gives none', () => {
  assert.deepEqual([...transferOf(ID)!], [0x01, 0x23, 0x45, 0x67]);
  assert.equal(transferOf('abcd'), null);
  assert.equal(transferOf('zzzzzzzzzzzzzzzz'), null);
});

test('the identifier is read the way the core writes it, in upper case', () => {
  const upper = 'ABCDEF0123456789'; // the core writes its hexadecimal digits in upper case (steganoscope.cpp hex)
  assert.deepEqual([...transferOf(upper)!], [0xab, 0xcd, 0xef, 0x01]);
  const r = new Recent();
  r.note(code(5, 0, upper), 0);
  assert.deepEqual([...r.transfer()!], [0xab, 0xcd, 0xef, 0x01], 'a sender names the broadcast it showed');
  assert.deepEqual([...new Scans(new Reader(), upper).transfer()!], [0xab, 0xcd, 0xef, 0x01], 'a reader names the broadcast it reads');
});

test('a sender knows its broadcast and which codes it showed a moment ago', () => {
  const r = new Recent();
  assert.equal(r.transfer(), null);
  r.note(code(300), 1000);
  r.note('not a code', 1100);
  assert.deepEqual([...r.transfer()!], [1, 0x23, 0x45, 0x67]);
  assert.ok(r.has(300 % 256, 1000 + KEEP_MS - 1), 'the low byte of the number');
  assert.ok(!r.has(300 % 256, 1000 + KEEP_MS + 1), 'a code shown long ago does not count');
  assert.ok(!r.has(7, 1500));
});

test('a sender does not keep codes without end', () => {
  const r = new Recent();
  for (let i = 0; i < 5000; i++) r.note(code(i), i);
  assert.ok(r.has(4999 % 256, 5000));
  assert.ok(r.size() <= 1024);
});

test('a phone is told it greeted by the start of its fingerprint, if one phone greeted with it', () => {
  const key = (n: number) => Uint8Array.from({ length: 33 }, (_, i) => (n * 13 + i * 5 + (i === 0 ? 2 : 0)) & 255);
  const print = fingerprintOf(key(1));
  let roster = emptyRoster(key(1000));
  assert.ok(!greetedBy(roster, print.slice(0, 2)));
  roster = hear(roster, print, 1000);
  assert.ok(greetedBy(roster, print.slice(0, 2)));
  assert.ok(!greetedBy(roster, Uint8Array.of(print[0] ^ 1, print[1])));
  assert.ok(!greetedBy(roster, new Uint8Array(0)), 'an empty nickname names nobody');
});

test('two users of one microphone: it stops only when the last has stopped', () => {
  const log: string[] = [];
  const base: Ears = { rate: () => 48000, play: () => log.push('play'), listen: () => log.push('listen'), heard: () => ({ rate: 48000, samples: new Uint8Array(0) }), stop: () => log.push('stop') };
  const ears = shareEars(base);
  ears.listen(); ears.listen();
  assert.deepEqual(log, ['listen']);
  ears.stop();
  assert.deepEqual(log, ['listen']);
  ears.stop();
  assert.deepEqual(log, ['listen', 'stop']);
  ears.stop(); // too many stops change nothing
  ears.listen();
  assert.deepEqual(log, ['listen', 'stop', 'listen']);
});

test('a microphone that may not be used is not counted as in use', () => {
  let allowed = false;
  const base: Ears = { rate: () => 48000, play: () => {}, listen: () => { if (!allowed) throw new Error('no'); }, heard: () => ({ rate: 48000, samples: new Uint8Array(0) }), stop: () => {} };
  const ears = shareEars(base);
  assert.throws(() => ears.listen());
  allowed = true;
  ears.listen();
  ears.stop();
});

test('a reading phone feeds the camera\'s codes to its rules, and says which code it read last and where it began', () => {
  const reader = new Reader();
  const s = new Scans(reader, ID);
  assert.equal(s.fresh(0), null);
  s.scan(code(40, 5), 1000);
  s.scan(code(41, 5, 'ffffffffffffffff'), 1100); // another broadcast
  s.scan('hello', 1200);
  assert.equal(s.fresh(1500), 40);
  assert.equal(s.fresh(1000 + FRESH_MS + 1), null, 'nothing read for a while');
  assert.deepEqual([...s.transfer()!], [1, 0x23, 0x45, 0x67]);
  assert.equal(s.started({ first: 0, parts: new Array(10) }), 0);
  assert.equal(s.started({ first: 5, parts: new Array(10) }), 128);
  assert.equal(s.started({ first: 9, parts: new Array(10) }), 230);
});

test('what the camera read reaches the reader\'s counting of lost codes', () => {
  const reader = new Reader();
  const s = new Scans(reader, ID);
  // 14 codes read of 28 shown, one unit: a gap of one code each time; far fewer than sent, for more than the window
  let out = null;
  for (let i = 0; i < 80 && !out; i++) { const t = i * 100; s.scan(code(i * 4, 3), t); out = reader.next(t); }
  assert.ok(out && out.kind === 'word');
});
