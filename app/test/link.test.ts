import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { fromPcm16, toPcm16, type Hush } from './helpers/chirp.ts';
import { laterAir, referenceAir } from './helpers/air.ts';
import type { Air } from '../src/lib/air.ts';
import { Adapt } from '../src/lib/adapt.ts';
import { Reader } from '../src/lib/reader.ts';
import { ReaderLink, SenderLink, type LinkEvent } from '../src/lib/link.ts';
import type { Ears } from '../src/lib/hello.ts';

const hushOf = (appKey: string): Hush => (minute, nonce, n) => {
  const out = new Uint8Array(n);
  for (let at = 0, counter = 0; at < n; counter++) {
    const m = createHmac('sha256', appKey).update(`${minute}:${counter}:`).update(nonce).digest();
    for (let i = 0; i < m.length && at < n; i++) out[at++] = m[i];
  }
  return out;
};
const HUSH = hushOf('official build key');
const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (seed * 37 + i * 11 + 5) & 255);
const TRANSFER = bytes(4, 9);

// A room: one clock moved by hand, timers that fire when it passes them, and the air between the phones.
class Room {
  t = 1_800_000_000_000;
  private queue: { at: number; fn: () => void; id: number }[] = [];
  private nextId = 1;
  private seed = 11;
  phones: Phone[] = [];
  random = () => (this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  after = (ms: number, fn: () => void) => {
    const id = this.nextId++;
    this.queue.push({ at: this.t + ms, fn, id });
    return () => { this.queue = this.queue.filter(q => q.id !== id); };
  };
  run(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.queue.sort((a, b) => a.at - b.at);
      const next = this.queue[0];
      if (!next || next.at > end) break;
      this.queue.shift();
      this.t = next.at;
      next.fn();
    }
    this.t = end;
  }
}

class Phone {
  played = 0; audible: { pcm: Uint8Array; rate: number }[] = []; listening = false; failListen = false; rate = 48000;
  private ring = new Float32Array(0);
  room: Room;
  constructor(room: Room) { this.room = room; room.phones.push(this); }
  private take(sound: Float32Array, lead: number, tail: number) {
    const air = new Float32Array(Math.round(this.rate * lead) + sound.length + Math.round(this.rate * tail));
    air.set(sound, Math.round(this.rate * lead));
    for (const p of this.room.phones) if (p !== this && p.listening) p.hear(air);
  }
  hear(air: Float32Array) {
    const keep = this.rate * 16, joined = new Float32Array(this.ring.length + air.length);
    joined.set(this.ring); joined.set(air, this.ring.length);
    this.ring = joined.length > keep ? joined.subarray(joined.length - keep) : joined;
  }
  ears: Ears = {
    rate: () => this.rate,
    play: pcm => { this.played++; this.take(fromPcm16(pcm), 0.4, 0.4); },
    playAudible: (pcm, rate) => { this.audible.push({ pcm, rate }); this.take(fromPcm16(pcm), 0.4, 0.8); },
    listen: () => { if (this.failListen) throw new Error('the microphone is not allowed'); this.listening = true; },
    heard: () => ({ rate: this.rate, samples: toPcm16(this.ring) }),
    stop: () => { this.listening = false; this.ring = new Float32Array(0); },
  };
}

// A sender with the settings the tests use, and what its link told the screen.
function sender(room: Room, phone: Phone, o: { loop?: number; greeted?: boolean; shown?: boolean; air?: Air; notes?: [string, string][] } = {}) {
  const adapt = new Adapt({ transfer: TRANSFER, pieces: 400, loop: o.loop ?? 60, greeted: () => o.greeted ?? true, shown: () => o.shown ?? true, speed: { set: 5, min: 0 }, density: { set: 4, min: 0 } });
  const log = { levels: [] as [number, number][], order: [] as { first: { start: number; length: number }[]; replay: number[] }[], events: [] as LinkEvent[], failed: [] as string[] };
  const link = new SenderLink({
    ears: phone.ears, air: o.air ?? referenceAir([HUSH]), adapt, now: () => room.t, after: room.after,
    levels: (speed, density) => log.levels.push([speed, density]),
    order: (first, replay) => log.order.push({ first, replay }),
    event: e => log.events.push(e),
    failed: why => log.failed.push(why),
    note: o.notes && ((what, detail) => o.notes!.push([what, detail])),
  });
  return { adapt, log, link };
}

function reader(room: Room, phone: Phone, o: { fresh?: number | null; started?: number; who?: number; air?: Air; notes?: [string, string][] } = {}) {
  const r = new Reader(), events: string[] = [], failed: string[] = [];
  const alias = bytes(2, o.who ?? 1);
  const link = new ReaderLink({
    ears: phone.ears, air: o.air ?? referenceAir([HUSH]), reader: r, now: () => room.t, after: room.after, random: room.random,
    transfer: TRANSFER, alias, fresh: () => (o.fresh === undefined ? 7 : o.fresh), started: () => o.started ?? 0,
    event: e => events.push(e), failed: why => failed.push(why),
    note: o.notes && ((what, detail) => o.notes!.push([what, detail])),
  });
  return { r, link, events, failed, alias };
}

// Codes read every 200 ms, every other one lost, for `ms`: what a camera that cannot keep up gives.
function poor(room: Room, r: Reader, ms: number, seed = { n: 0 }) {
  for (let t = 0; t < ms; t += 200) {
    r.scan(room.t, { unit: 0, seed: seed.n, symbols: 1 });
    seed.n += 2;
    room.run(200);
  }
}
function good(room: Room, r: Reader, ms: number, seed = { n: 0 }) {
  for (let t = 0; t < ms; t += 200) {
    r.scan(room.t, { unit: 0, seed: seed.n, symbols: 1 });
    seed.n += 1;
    room.run(200);
  }
}

test('a reader binds soon after it has read a code, and again about every minute', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const s = sender(room, a), r = reader(room, b);
  s.link.start(); r.link.start();
  room.run(8_000);
  assert.equal(s.adapt.readers(room.t), 1);
  assert.ok(b.played >= 1 && b.played <= 2, `${b.played}`);
  room.run(180_000);
  assert.equal(s.adapt.readers(room.t), 1, 'it stays bound');
  assert.ok(b.played >= 3 && b.played <= 6, `${b.played} frames in three minutes`);
});

test('a reader that has read no code does not bind and says nothing', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const s = sender(room, a), r = reader(room, b, { fresh: null });
  s.link.start(); r.link.start();
  poor(room, r.r, 12_000);
  room.run(5_000);
  assert.equal(b.played, 0);
  assert.equal(s.adapt.readers(room.t), 0);
  assert.deepEqual(s.log.levels, []);
});

test('a reader that cannot keep up asks for slower; the sender steps down once, shows who asked, and plays what it heard back where it can be heard', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const s = sender(room, a), r = reader(room, b);
  s.link.start(); r.link.start();
  room.run(5_000);
  poor(room, r.r, 9_000);
  good(room, r.r, 12_000, { n: 1000 });
  room.run(3_000);
  assert.equal(s.adapt.level('speed'), 4);
  assert.equal(s.adapt.level('density'), 4);
  assert.deepEqual(s.log.levels, [[4, 4]]);
  const asked = s.log.events.filter(e => e.kind === 'slower');
  assert.equal(asked.length, 1);
  assert.deepEqual(Array.from(asked[0].alias), Array.from(r.alias));
  assert.deepEqual(r.events.filter(e => e === 'slower'), ['slower'], 'the reader shows the same icon');
  assert.ok(a.audible.length >= 2, `${a.audible.length} frames played back`); // the bind and the word
  assert.ok(a.audible.every(x => x.rate === 48000));
});

test('what a reader missed goes to the sender as pieces to send first', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const s = sender(room, a), r = reader(room, b);
  s.link.start(); r.link.start();
  room.run(5_000);
  const have = Array.from({ length: 40 }, (_, i) => !(i >= 4 && i <= 6));
  r.r.progress(room.t, have, 30);
  r.r.progress(room.t + 1, have, 2);
  room.run(5_000);
  const first = s.log.order.flatMap(o => o.first);
  assert.deepEqual(first, [{ start: 4, length: 3 }]);
  assert.ok(s.log.events.some(e => e.kind === 'missed'));
});

test('where a reader began makes the sender replay from the start up to it, and shows it', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const s = sender(room, a), r = reader(room, b, { started: 120 });
  s.link.start(); r.link.start();
  room.run(8_000);
  assert.deepEqual(s.log.order.flatMap(o => o.replay), [120]);
  assert.ok(s.log.events.some(e => e.kind === 'began'));
});

test('a reader with everything says so, and the sender notes it', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const s = sender(room, a), r = reader(room, b);
  s.link.start(); r.link.start();
  room.run(5_000);
  r.r.progress(room.t, [true, true, true], 2);
  room.run(5_000);
  assert.ok(s.log.events.some(e => e.kind === 'allReceived'));
  assert.equal(s.adapt.complete(room.t), 1);
  assert.deepEqual(r.events.filter(e => e === 'allReceived'), ['allReceived']);
});

test('a phone that never greeted is not bound, whatever it says', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const s = sender(room, a, { greeted: false }), r = reader(room, b);
  s.link.start(); r.link.start();
  room.run(5_000);
  poor(room, r.r, 9_000);
  assert.deepEqual(s.log.levels, []);
  assert.equal(s.adapt.readers(room.t), 0);
  assert.equal(a.audible.length, 0, 'nothing refused is played back');
});

test('a sender that may not use the microphone says so, and stops', () => {
  const room = new Room(), a = new Phone(room);
  a.failListen = true;
  const s = sender(room, a);
  s.link.start();
  assert.equal(s.log.failed.length, 1);
  room.run(5_000);
  assert.equal(a.played, 0);
});

test('stopping cancels everything: nothing is played or heard afterwards', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const s = sender(room, a), r = reader(room, b);
  s.link.start(); r.link.start();
  room.run(5_000);
  s.link.stop(); r.link.stop();
  const played = b.played;
  poor(room, r.r, 9_000);
  assert.equal(b.played, played);
  assert.equal(a.listening, false);
  assert.equal(b.listening, false);
});

// The native core makes and reads the sound on another thread: its answers come later, as promises. The two ends still find each other.
test('when the air answers later, a reader still binds and the sender still hears it', async () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), air = laterAir(referenceAir([HUSH]));
  const s = sender(room, a, { air }), r = reader(room, b, { air });
  s.link.start(); r.link.start();
  for (let i = 0; i < 12; i++) { room.run(1000); for (let k = 0; k < 50; k++) await new Promise(res => setImmediate(res)); }
  assert.equal(s.adapt.readers(room.t), 1);
  assert.ok(b.played >= 1 && b.played <= 2, `${b.played}`);
  assert.deepEqual(r.failed, []);
});

test('when the air answers later, stopping the sender drops a look that was being read', async () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), air = laterAir(referenceAir([HUSH]));
  const s = sender(room, a, { air }), r = reader(room, b);
  s.link.start(); r.link.start();
  room.run(1500);
  s.link.stop();
  for (let k = 0; k < 100; k++) await new Promise(res => setImmediate(res));
  room.run(10_000);
  assert.equal(s.adapt.readers(room.t), 0, 'nothing is taken in after a stop');
});

// So that a build made for measuring can say afterwards where feedback stopped: what was said, what was heard, and why a phone was not listened to.
test('the two ends of feedback note what they say and hear, and why a reader is not listened to', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), sent: [string, string][] = [], read: [string, string][] = [];
  const s = sender(room, a, { notes: sent }), r = reader(room, b, { notes: read });
  s.link.start(); r.link.start();
  poor(room, r.r, 20_000);
  assert.ok(read.some(([w, d]) => w === 'said' && d === 'bind'), `the reader notes its bind: ${JSON.stringify(read)}`);
  assert.ok(sent.some(([w, d]) => w === 'heard' && d === 'bind: taken'), `the sender notes the bind it took: ${JSON.stringify(sent)}`);
  assert.ok(read.some(([w, d]) => w === 'said' && d !== 'bind'), 'and the reader notes a word it says after that');

  const room2 = new Room(), c = new Phone(room2), d = new Phone(room2), sent2: [string, string][] = [];
  const s2 = sender(room2, c, { greeted: false, notes: sent2 }), r2 = reader(room2, d);
  s2.link.start(); r2.link.start();
  poor(room2, r2.r, 8_000);
  assert.ok(sent2.some(([w, x]) => w === 'heard' && x === 'bind: refused, has not greeted'), `an ungreeted reader is noted: ${JSON.stringify(sent2)}`);

  const room3 = new Room(), e = new Phone(room3), f = new Phone(room3), sent3: [string, string][] = [];
  const s3 = sender(room3, e, { shown: false, notes: sent3 }), r3 = reader(room3, f);
  s3.link.start(); r3.link.start();
  poor(room3, r3.r, 8_000);
  assert.ok(sent3.some(([w, x]) => w === 'heard' && x === 'bind: refused, no such code was shown'), `a code that was not shown is noted: ${JSON.stringify(sent3)}`);

  const room4 = new Room(), g = new Phone(room4), h = new Phone(room4), read4: [string, string][] = [];
  const r4 = reader(room4, h, { fresh: null, notes: read4 });
  void g; r4.link.start();
  poor(room4, r4.r, 8_000);
  assert.ok(read4.some(([w, x]) => w === 'waiting' && x === 'no code read lately'), `a reader that has read no code says so: ${JSON.stringify(read4)}`);
});
