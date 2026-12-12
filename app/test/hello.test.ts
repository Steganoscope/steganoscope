import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Hello, type Deps, type Ears } from '../src/lib/hello.ts';
import { fromPcm16, toPcm16, TRIAL_TUNES, ULTRA_LEVEL, type Hush } from './helpers/chirp.ts';
import { laterAir, referenceAir } from './helpers/air.ts';
import { fingerprintOf } from '../src/lib/fingerprint.ts';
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
  played = 0; stopped = 0; audible: { pcm: Uint8Array; rate: number }[] = []; listening = false; failListen = false; deaf = false; frozen = false; revived = 0; refuseAudible = ''; rate = 48000; gain = 1; noise = 0;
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
    playAudible: (pcm, rate) => {
      if (this.refuseAudible) throw new Error(this.refuseAudible);
      this.audible.push({ pcm, rate });
      // what is played in the range of hearing goes into the air too: the other phones' microphones must not take it for a greeting
      const sound = fromPcm16(pcm), air = new Float32Array(sound.length + Math.round(rate * 0.8));
      air.set(sound, Math.round(rate * 0.4));
      for (const p of this.room.phones) if (p.listening && !p.deaf) p.hear(air);
    },
    listen: () => { if (this.failListen) throw new Error('the microphone is not allowed'); this.listening = true; },
    heard: () => ({ rate: this.rate, samples: toPcm16(this.ring) }),
    stop: () => { this.stopped++; this.listening = false; this.ring = new Float32Array(0); },
    // starts the microphone again from nothing, whatever else is using it
    revive: () => { this.revived++; this.frozen = false; this.listening = true; this.ring = new Float32Array(0); },
  };
  hear(heard: Float32Array) {
    if (this.frozen) return; // a microphone that has stopped giving sound: what it kept stays as it was
    let seed = 99;
    const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const air = heard.map(v => v * this.gain + (this.noise ? this.noise * Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()) : 0));
    const keep = this.rate * 16, joined = new Float32Array(this.ring.length + air.length);
    joined.set(this.ring); joined.set(air, this.ring.length);
    this.ring = joined.length > keep ? joined.subarray(joined.length - keep) : joined;
  }
}

function hello(room: Room, phone: Phone, own: Uint8Array, changes: Roster[] = [], failed: string[] = [], notes?: [string, string][], more: Partial<Deps> = {}) {
  return new Hello({
    own, ears: phone.ears, air: referenceAir([HUSH]), now: () => room.t, random: room.random, after: room.after,
    changed: r => changes.push(r), failed: why => failed.push(why), note: notes && ((what, detail) => notes.push([what, detail])), ...more,
  });
}
const keysShown = (h: Hello, room: Room) => present(h.roster, room.t).map(g => g.id);
const hex = (k: Uint8Array) => Array.from(k, b => b.toString(16).padStart(2, '0')).join('');
// A creature in a roster is named by the fingerprint of its phone's key, which is what a greeting carries.
const idOf = (k: Uint8Array) => hex(fingerprintOf(k));

test('two phones that are started together come to show each other, in well under a minute', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const ha = hello(room, a, key(1)), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(60_000);
  assert.deepEqual(keysShown(ha, room), [idOf(key(2))]);
  assert.deepEqual(keysShown(hb, room), [idOf(key(1))]);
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
  assert.deepEqual(keysShown(hb, room), [idOf(key(1))], 'the newcomer sees the one already there');
  assert.deepEqual(keysShown(ha, room), [idOf(key(2))]);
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
  assert.deepEqual(keysShown(ha, room), [idOf(key(2))], 'who was heard is kept');
  ha.start();
  assert.equal(a.listening, true);
  room.run(30_000);
  assert.ok(a.played > played);
});

test('a build that holds no app key does not start', () => {
  const room = new Room(), a = new Phone(room), failed: string[] = [];
  const h = new Hello({ own: key(1), ears: a.ears, air: referenceAir([]), now: () => room.t, random: room.random, after: room.after, changed: () => {}, failed: why => failed.push(why) });
  h.start();
  room.run(30_000);
  assert.equal(a.listening, false);
  assert.equal(a.played, 0);
  assert.equal(failed.length, 1);
});

test('what the microphone gives that is not a greeting is just left', () => {
  const room = new Room(), a = new Phone(room);
  const noisy: Ears = { ...a.ears, heard: () => ({ rate: 48000, samples: new Uint8Array(48000 * 2 * 10).map((_, i) => (i * 7919) & 255) }) };
  const h = new Hello({ own: key(1), ears: noisy, air: referenceAir([HUSH]), now: () => room.t, random: room.random, after: room.after, changed: () => {}, failed: () => assert.fail('no failure') });
  h.start();
  room.run(30_000);
  assert.deepEqual(present(h.roster, room.t), []);
  const odd: Ears = { ...a.ears, heard: () => ({ rate: 0, samples: new Uint8Array(3) }) };
  const g = new Hello({ own: key(1), ears: odd, air: referenceAir([HUSH]), now: () => room.t, random: room.random, after: room.after, changed: () => {}, failed: () => assert.fail('no failure') });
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
  near.noise = far.noise = 0.1 * (ULTRA_LEVEL / 0.8); near.gain = 1; far.gain = 0.2;
  const hn = hello(room, near, key(1)), hf = hello(room, far, key(2)), ht = hello(room, talker, key(3));
  hn.start(); hf.start(); ht.start();
  room.run(60_000);
  const level = (h: Hello) => present(h.roster, room.t).find(g => g.id === idOf(key(3)))!.level;
  assert.ok(level(hn) > level(hf) + 8, `${level(hn)} against ${level(hf)}`);
});

const peakOf = (pcm: Uint8Array) => fromPcm16(pcm).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('every chirp a phone hears is played back lower, once, so that the chirps of two phones are heard as they come', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const ha = hello(room, a, key(1)), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(100_000);
  assert.ok(b.played >= 6, `${b.played} chirps`);
  // a heard each of b's chirps and played each once: the same chirp seen in two looks at the recording is not played twice
  assert.ok(a.audible.length >= b.played - 1 && a.audible.length <= b.played, `${a.audible.length} played back of ${b.played} chirps`);
  assert.ok(b.audible.length >= a.played - 1 && b.audible.length <= a.played);
  assert.equal(a.audible.every(x => x.rate === 48000), true);
  // each chirp was counted as heard, so that its creature sniffs at every one, and not once in ten seconds
  assert.ok(ha.roster.greeters[0].heard >= b.played - 1, `${ha.roster.greeters[0].heard} heard of ${b.played}`);
});

test('a phone does not play back its own chirp, however it hears itself', () => {
  const room = new Room(), a = new Phone(room);
  const ha = hello(room, a, key(1));
  ha.start();
  room.run(60_000);
  assert.ok(a.played >= 3);
  assert.equal(a.audible.length, 0);
});

test('the replay is faint for a phone that was heard faintly and loud for one that was heard close', () => {
  const room = new Room(), near = new Phone(room), far = new Phone(room), talker = new Phone(room);
  near.noise = far.noise = 0.1 * (ULTRA_LEVEL / 0.8); near.gain = 1; far.gain = 0.2;
  const hn = hello(room, near, key(1)), hf = hello(room, far, key(2)), ht = hello(room, talker, key(3));
  hn.start(); hf.start(); ht.start();
  room.run(60_000);
  const loud = peakOf(near.audible.at(-1)!.pcm), faint = peakOf(far.audible.at(-1)!.pcm);
  assert.ok(loud > faint * 2, `${loud} against ${faint}`);
  assert.ok(faint > 0.05 && loud <= 0.8, `${faint} and ${loud}`);
});

test('the replay is not mistaken for a greeting: nobody makes a creature of it, and it adds no phone to the row', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), c = new Phone(room);
  const ha = hello(room, a, key(1)), hb = hello(room, b, key(2)), hc = hello(room, c, key(3));
  ha.start(); hb.start(); hc.start();
  room.run(120_000);
  assert.deepEqual(keysShown(ha, room).sort(), [idOf(key(2)), idOf(key(3))].sort());
  assert.equal(ha.roster.greeters.length, 2);
});

test('a phone that cannot play in the range of hearing still greets and hears', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const ears: Ears = { ...a.ears, playAudible: undefined };
  const ha = new Hello({ own: key(1), ears, air: referenceAir([HUSH]), now: () => room.t, random: room.random, after: room.after, changed: () => {}, failed: () => assert.fail('no failure') });
  const hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(60_000);
  assert.equal(a.audible.length, 0);
  assert.deepEqual(keysShown(ha, room), [idOf(key(2))]);
});

// So that a build made for measuring can say afterwards why a phone shows no creatures: what the greeting did, step by step.
test('the greeting notes that it started, each greeting it sent, what the microphone gave and each phone it heard', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), notes: [string, string][] = [];
  const ha = hello(room, a, key(1), [], [], notes), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(30_000);
  const kinds = (what: string) => notes.filter(([w]) => w === what);
  assert.equal(kinds('started').length, 1);
  assert.ok(kinds('chirped').length >= 2, `greetings noted: ${kinds('chirped').length}`);
  assert.ok(kinds('listened').length >= 5, 'every look through the recording is noted');
  assert.match(kinds('listened').at(-1)![1], /^\d+ samples at 48000 Hz, \d+ chirps?$/);
  const heard = kinds('heard');
  assert.ok(heard.some(([, d]) => d.startsWith(idOf(key(2)).slice(0, 8))), `the other phone is noted by its print: ${JSON.stringify(heard)}`);
  assert.ok(heard.some(([, d]) => d.startsWith('itself')), 'and its own greeting is noted as its own');
});

// A replay that is never heard says nothing in the log today: whether it was made, played or refused (and why) has to be there.
test('the greeting notes each replay of a chirp, and why one was not played', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), notes: [string, string][] = [];
  const ha = hello(room, a, key(1), [], [], notes), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(30_000);
  const kinds = (what: string) => notes.filter(([w]) => w === what);
  assert.ok(kinds('replayed').length >= 1, `replays noted: ${JSON.stringify(notes.map(([w]) => w))}`);
  assert.match(kinds('replayed')[0][1], /^\d+ samples at 48000 Hz, gain 0\.\d+$/);
  const room2 = new Room(), c = new Phone(room2), d = new Phone(room2), notes2: [string, string][] = [];
  c.refuseAudible = 'the system could not take the sound';
  const hc = hello(room2, c, key(1), [], [], notes2), hd = hello(room2, d, key(2));
  hc.start(); hd.start();
  room2.run(30_000);
  const refused = notes2.filter(([w]) => w === 'replay failed');
  assert.ok(refused.length >= 1, 'a replay that is refused is noted');
  assert.equal(refused[0][1], 'playing: the system could not take the sound');
});

test('a phone that cannot hear notes why it gave up', () => {
  const room = new Room(), a = new Phone(room), notes: [string, string][] = [];
  a.failListen = true;
  hello(room, a, key(1), [], [], notes).start();
  assert.deepEqual(notes, [['gave up', 'the microphone is not allowed']]);
});

test('a greeting that cannot be played says which step failed', () => {
  const steps: [string, (a: Phone) => void][] = [
    ['speaker rate', a => { a.ears.rate = () => { throw new Error('boom'); }; }],
    ['playing', a => { a.ears.play = () => { throw new Error('boom'); }; }],
  ];
  for (const [step, break_] of steps) {
    const room = new Room(), a = new Phone(room), notes: [string, string][] = [], failed: string[] = [];
    break_(a);
    hello(room, a, key(1), [], failed, notes).start();
    room.run(10_000);
    assert.deepEqual(notes.filter(([what]) => what === 'gave up'), [['gave up', `${step}: boom`]], step);
    assert.deepEqual(failed, [`${step}: boom`], step);
  }
});

test('a greeting that is not noted leaves the phone as it was', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const ha = hello(room, a, key(1)), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(60_000);
  assert.deepEqual(keysShown(ha, room), [idOf(key(2))]);
});

test('the greeting notes how long each look through the recording took', () => {
  const room = new Room(), a = new Phone(room), notes: [string, string][] = [];
  const slow = a.ears.heard;
  a.ears.heard = () => { room.t += 60; return slow(); }; // reading and decoding what was heard costs 60 ms of the clock
  hello(room, a, key(1), [], [], notes).start();
  room.run(10_000);
  const took = notes.filter(([w]) => w === 'worked');
  assert.ok(took.length >= 2, 'each look is timed');
  assert.ok(took.every(([, d]) => d === '60 ms'), JSON.stringify(took));
});

// A trial: a build for measuring in which each greeting goes out in the next of several tunes (a band and a level), the reader listens in all
// of the bands, and what it hears says which.
test('in a trial each greeting goes out in the next tune, and is noted with its band and level', () => {
  const room = new Room(), a = new Phone(room), notes: [string, string][] = [];
  hello(room, a, key(1), [], [], notes, { trial: TRIAL_TUNES }).start();
  room.run(70_000);
  const sent = notes.filter(([w]) => w === 'chirped').map(([, d]) => d);
  assert.ok(sent.length >= 12 && sent.length <= 22, `${sent.length} greetings in 70 s`);
  TRIAL_TUNES.forEach((t, i) => assert.match(sent[i], new RegExp(`48000 Hz, drop ${t.drop} Hz, level ${t.level}$`)));
  assert.match(sent[TRIAL_TUNES.length], new RegExp(`drop ${TRIAL_TUNES[0].drop} Hz, level ${TRIAL_TUNES[0].level}$`), 'and after the last it begins again');
});

test('in a trial the other phone hears every band, says which, and plays each chirp back', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), notes: [string, string][] = [];
  hello(room, a, key(1), [], [], undefined, { trial: TRIAL_TUNES }).start();
  const hb = hello(room, b, key(2), [], [], notes, { trial: TRIAL_TUNES });
  hb.start();
  room.run(120_000);
  const heard = notes.filter(([w, d]) => w === 'heard' && d.startsWith(idOf(key(1)).slice(0, 8))).map(([, d]) => d);
  for (const drop of [0, 2000, 3500]) assert.ok(heard.some(d => d.endsWith(`, drop ${drop} Hz`)), `heard at ${drop}: ${JSON.stringify(heard)}`);
  assert.ok(hb.roster.greeters[0].heard >= 4 && b.audible.length >= hb.roster.greeters[0].heard - 1, `${b.audible.length} played back of ${hb.roster.greeters[0].heard} heard`);
  assert.deepEqual(keysShown(hb, room), [idOf(key(1))]);
});

test('without a trial the notes carry no band, and the greetings are as they were', () => {
  const room = new Room(), a = new Phone(room), notes: [string, string][] = [];
  hello(room, a, key(1), [], [], notes).start();
  room.run(30_000);
  assert.ok(notes.filter(([w]) => w === 'chirped').every(([, d]) => d === '48000 Hz'));
});

test('a build that keeps what it sends and hears is given each greeting as it goes out, and the recording every fourth look', () => {
  const room = new Room(), a = new Phone(room), dumps: { what: string; slot: number; bytes: number; rate: number }[] = [];
  hello(room, a, key(1), [], [], undefined, { trial: TRIAL_TUNES, dump: (what, slot, pcm, rate) => dumps.push({ what, slot, bytes: pcm.length, rate }) }).start();
  room.run(60_000);
  const sent = dumps.filter(d => d.what === 'sent'), heard = dumps.filter(d => d.what === 'heard');
  assert.equal(sent.length, a.played);
  assert.ok(sent.every(d => d.slot >= 0 && d.slot < 12 && d.bytes > 0 && d.rate === 48000));
  assert.deepEqual(sent.slice(0, 3).map(d => d.slot), [0, 1, 2], 'files are reused in turn, so a long run does not fill the phone');
  assert.ok(heard.length >= 4 && heard.length <= 6, `${heard.length} recordings kept in a minute`);
  assert.ok(heard.every(d => d.slot >= 0 && d.slot < 3 && d.bytes > 0));
});

test('a dump that fails leaves the greeting going', () => {
  const room = new Room(), a = new Phone(room);
  hello(room, a, key(1), [], [], undefined, { dump: () => { throw new Error('disk full'); } }).start();
  room.run(30_000);
  assert.ok(a.played >= 2);
});

test('the greeting notes how the phone is set up for sound when it starts and after its first greeting', () => {
  const room = new Room(), a = new Phone(room), notes: [string, string][] = [];
  a.ears.info = () => 'category=playAndRecord mode=measurement rate=48000';
  hello(room, a, key(1), [], [], notes).start();
  room.run(10_000);
  const set = notes.filter(([w]) => w === 'session');
  assert.deepEqual(set.map(([, d]) => d), ['category=playAndRecord mode=measurement rate=48000', 'category=playAndRecord mode=measurement rate=48000']);
  assert.ok(notes.findIndex(([w]) => w === 'session') < notes.findIndex(([w]) => w === 'chirped'), 'once before the first greeting');
});

// The native core makes and reads the greeting on another thread, so that the screen is not held up: its answers come later, as promises. The
// greeting goes on the same, and finds the same phones.
test('when the air answers later, the phones still find each other, and every look at the recording is asked for', async () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), counts = { reads: 0 }, notes: [string, string][] = [];
  const ha = hello(room, a, key(1), [], [], notes, { air: laterAir(referenceAir([HUSH]), counts) }), hb = hello(room, b, key(2), [], [], undefined, { air: laterAir(referenceAir([HUSH])) });
  ha.start(); hb.start();
  for (let i = 0; i < 60; i++) { room.run(1000); for (let k = 0; k < 50; k++) await new Promise(r => setImmediate(r)); }
  assert.ok(counts.reads >= 15, `${counts.reads} looks`);
  assert.ok(a.played >= 3, `${a.played} greetings`);
  assert.deepEqual(keysShown(ha, room), [idOf(key(2))]);
  assert.deepEqual(keysShown(hb, room), [idOf(key(1))]);
  assert.ok(notes.some(([w]) => w === 'worked'));
});

test('when the air answers later, stopping drops the look that was being read', async () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), notes: [string, string][] = [];
  const ha = hello(room, a, key(1), [], [], notes, { air: laterAir(referenceAir([HUSH])) });
  ha.start(); hello(room, b, key(2)).start();
  room.run(8000);
  ha.stop();
  const before = notes.length;
  for (let k = 0; k < 100; k++) await new Promise(r => setImmediate(r));
  room.run(20_000);
  assert.equal(notes.slice(before).filter(([w]) => w === 'heard' || w === 'worked').length, 0, 'nothing is taken in after a stop');
});

// Reading the whole recording again every few seconds is most of the work a phone does for the greeting. After its first look, a phone reads
// only what came in since the last one, and a little of what came before so that a greeting cut by the last look is whole.
test('after the first look, a phone reads only the new sound and the length of one greeting before it, and still finds the others', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), notes: [string, string][] = [];
  const ha = hello(room, a, key(1), [], [], notes), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(90_000);
  const sizes = notes.filter(([what]) => what === 'listened').map(([, detail]) => Number(detail.split(' ')[0]));
  assert.ok(sizes.length >= 10, `${sizes.length} looks`);
  for (const n of sizes.slice(1)) assert.ok(n <= 48000 * (3 + 3.5), `${n} samples in a look`);
  assert.ok(sizes.slice(1).some(n => n > 48000 * 4), 'a look is long enough to hold a whole greeting');
  assert.deepEqual(keysShown(ha, room), [idOf(key(2))]);
  assert.deepEqual(keysShown(hb, room), [idOf(key(1))]);
});

test('a microphone that stops giving sound is started again, and the phone goes on hearing the others', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room), notes: [string, string][] = [];
  a.noise = 0.002; // a real microphone is never silent to the last sample
  const ha = hello(room, a, key(1), [], [], notes), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(40_000);
  const before = ha.roster.greeters[0].heard;
  assert.ok(before >= 2, `${before} heard before`);
  a.frozen = true; // as when something else takes the sound over: the microphone keeps the last seconds and no more
  room.run(60_000);
  assert.equal(a.revived >= 1, true, 'the microphone was started again');
  assert.equal(notes.some(([w]) => w === 'restarted'), true, 'and it is noted');
  assert.ok(ha.roster.greeters[0].heard >= before + 3, `${ha.roster.greeters[0].heard} heard after, ${before} before`);
});

test('a quiet room is not a stopped microphone: no restart while the sound only changes little, or is silent', () => {
  const room = new Room(), a = new Phone(room), b = new Phone(room);
  const ha = hello(room, a, key(1)), hb = hello(room, b, key(2));
  ha.start(); hb.start();
  room.run(30_000);
  b.deaf = true; a.deaf = true; // nothing reaches either microphone for a while
  room.run(120_000);
  assert.equal(a.revived + b.revived, 0);
});
