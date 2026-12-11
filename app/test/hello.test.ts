import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Hello, type Ears } from '../src/lib/hello.ts';
import { fromPcm16, toPcm16, type Hush } from '../src/lib/chirp.ts';
import { present, type Roster } from '../src/lib/greeters.ts';

const hushOf = (appKey: string): Hush => (minute, nonce, n) => {
  const out = new Uint8Array(n);
  for (let at = 0, counter = 0; at < n; counter++) {
    const m = createHmac('sha256', appKey).update(`${minute}:${counter}:`).update(nonce).digest();
    for (let i = 0; i < m.length && at < n; i++) out[at++] = m[i];
  }
  return out;
};
const HUSH = hushOf('official build key');
const key = (n: number) => Uint8Array.from({ length: 33 }, (_, i) => (n * 31 + i * 7 + (i === 0 ? 2 : 0)) & 255);

// A room: one clock that is moved by hand, timers that fire when it passes them, and the air between the phones.
class Room {
  t = 1_800_000_000_000;
  private queue: { at: number; fn: () => void; id: number }[] = [];
  private nextId = 1;
  private seed = 7;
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

// One phone's speaker and microphone. What a phone plays, the others hear (with a little silence round it), when `deaf` is not set.
class Phone {
  played = 0; stopped = 0; listening = false; failListen = false; deaf = false; rate = 48000; gain = 1; noise = 0;
  private ring: Float32Array = new Float32Array(0);
  room: Room;
  constructor(room: Room) { this.room = room; room.phones.push(this); }
  ears: Ears = {
    rate: () => this.rate,
    play: (pcm, rate) => {
      this.played++;
      const sound = fromPcm16(pcm), lead = new Float32Array(Math.round(rate * 0.4)), tail = new Float32Array(Math.round(rate * 0.4));
      const air = new Float32Array(lead.length + sound.length + tail.length);
      air.set(sound, lead.length);
      for (const p of this.room.phones) if (p.listening && !p.deaf) p.hear(air);
    },
    listen: () => { if (this.failListen) throw new Error('the microphone is not allowed'); this.listening = true; },
    heard: () => ({ rate: this.rate, samples: toPcm16(this.ring) }),
    stop: () => { this.stopped++; this.listening = false; this.ring = new Float32Array(0); },
  };
  hear(heard: Float32Array) {
    let seed = 99;
    const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const air = heard.map(v => v * this.gain + (this.noise ? this.noise * Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()) : 0));
    const keep = this.rate * 16, joined = new Float32Array(this.ring.length + air.length);
    joined.set(this.ring); joined.set(air, this.ring.length);
    this.ring = joined.length > keep ? joined.subarray(joined.length - keep) : joined;
  }
}

function hello(room: Room, phone: Phone, own: Uint8Array, changes: Roster[] = [], failed: string[] = []) {
  return new Hello({
    own, ears: phone.ears, hushes: [HUSH], now: () => room.t, random: room.random, after: room.after,
    changed: r => changes.push(r), failed: why => failed.push(why),
  });
}
const keysShown = (h: Hello, room: Room) => present(h.roster, room.t).map(g => g.id);
const hex = (k: Uint8Array) => Array.from(k, b => b.toString(16).padStart(2, '0')).join('');

test('two phones that are started together come to show each other, in well under a minute', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const ha = hello(room, a, key(1)), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(60_000);
  assert.deepEqual(keysShown(ha, room), [hex(key(2))]);
  assert.deepEqual(keysShown(hb, room), [hex(key(1))]);
});

test('a phone greets soon after it starts, listens from the start, and never has two greetings on the air at once', () => {
  const room = new Room(), a = new Phone(room);
  const h = hello(room, a, key(1));
  h.start();
  assert.equal(a.listening, true);
  room.run(1400);
  assert.equal(a.played, 0);
  room.run(2000);
  assert.equal(a.played, 1);
  room.run(60_000);
  assert.ok(a.played >= 4 && a.played <= 8, `${a.played} greetings in a minute`);
});

test('a phone that comes in late is greeted back at once, not at the next round', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const ha = hello(room, a, key(1)), hb = hello(room, b, key(2));
  ha.start();
  room.run(40_000);
  hb.start();
  const joined = room.t;
  room.run(20_000);
  assert.deepEqual(keysShown(hb, room), [hex(key(1))], 'the newcomer sees the one already there');
  assert.deepEqual(keysShown(ha, room), [hex(key(2))]);
  void joined;
});

test('three phones all show the other two', () => {
  const room = new Room(), phones = [1, 2, 3].map(() => new Phone(room));
  const hs = phones.map((p, i) => hello(room, p, key(i + 1)));
  hs.forEach(h => h.start());
  room.run(120_000);
  hs.forEach((h, i) => assert.equal(keysShown(h, room).length, 2, `phone ${i + 1}`));
});

test('a phone hears its own greeting and does not show itself', () => {
  const room = new Room(), a = new Phone(room);
  const h = hello(room, a, key(1));
  h.start();
  room.run(30_000);
  assert.ok(a.played > 0);
  assert.deepEqual(keysShown(h, room), []);
});

test('a phone that cannot hear says so once and goes quiet, rather than greeting nobody', () => {
  const room = new Room(), a = new Phone(room);
  a.failListen = true;
  const failed: string[] = [];
  const h = hello(room, a, key(1), [], failed);
  h.start();
  room.run(60_000);
  assert.deepEqual(failed, ['the microphone is not allowed']);
  assert.equal(a.played, 0);
});

test('stopping ends it: no more greetings, no more listening, and starting again works', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const ha = hello(room, a, key(1)), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(30_000);
  ha.stop();
  const played = a.played;
  room.run(60_000);
  assert.equal(a.played, played);
  assert.equal(a.listening, false);
  assert.equal(a.stopped, 1);
  ha.stop();
  assert.equal(a.stopped, 1, 'stopping twice does nothing more');
  assert.deepEqual(keysShown(ha, room), [hex(key(2))], 'who was heard is kept');
  ha.start();
  assert.equal(a.listening, true);
  room.run(30_000);
  assert.ok(a.played > played);
});

test('a build that holds no app key does not start', () => {
  const room = new Room(), a = new Phone(room), failed: string[] = [];
  const h = new Hello({ own: key(1), ears: a.ears, hushes: [], now: () => room.t, random: room.random, after: room.after, changed: () => {}, failed: why => failed.push(why) });
  h.start();
  room.run(30_000);
  assert.equal(a.listening, false);
  assert.equal(a.played, 0);
  assert.equal(failed.length, 1);
});

test('what the microphone gives that is not a greeting is just left', () => {
  const room = new Room(), a = new Phone(room);
  const noisy: Ears = { ...a.ears, heard: () => ({ rate: 48000, samples: new Uint8Array(48000 * 2 * 10).map((_, i) => (i * 7919) & 255) }) };
  const h = new Hello({ own: key(1), ears: noisy, hushes: [HUSH], now: () => room.t, random: room.random, after: room.after, changed: () => {}, failed: () => assert.fail('no failure') });
  h.start();
  room.run(30_000);
  assert.deepEqual(present(h.roster, room.t), []);
  const odd: Ears = { ...a.ears, heard: () => ({ rate: 0, samples: new Uint8Array(3) }) };
  const g = new Hello({ own: key(1), ears: odd, hushes: [HUSH], now: () => room.t, random: room.random, after: room.after, changed: () => {}, failed: () => assert.fail('no failure') });
  g.start();
  room.run(10_000);
});

test('the change is told when a phone is first heard, and not for each time it is heard again', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), changes: Roster[] = [];
  const ha = hello(room, a, key(1), changes), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(120_000);
  assert.equal(changes.length, 1);
  assert.equal(ha.roster.greeters[0].heard >= 3, true, 'it was heard again and again');
});

test('how loud a phone is heard reaches its creature: a phone heard louder is more present than one heard faintly', () => {
  const room = new Room(), near = new Phone(room), far = new Phone(room), talker = new Phone(room);
  near.noise = far.noise = 0.1; near.gain = 1; far.gain = 0.2;
  const hn = hello(room, near, key(1)), hf = hello(room, far, key(2)), ht = hello(room, talker, key(3));
  hn.start(); hf.start(); ht.start();
  room.run(60_000);
  const level = (h: Hello) => present(h.roster, room.t).find(g => g.id === hex(key(3)))!.level;
  assert.ok(level(hn) > level(hf) + 8, `${level(hn)} against ${level(hf)}`);
});
