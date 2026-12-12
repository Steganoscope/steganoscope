// The greeting, running: a phone listens for the ultrasound greetings of others (lib/air.ts, native/core/chirp.cpp), sends its own fingerprint now
// and then, and answers a phone it has just heard for the first time, so that a newcomer sees the others soon. Who is
// there is kept in a roster (lib/greeters.ts). The sound side, the clock, the timers and the modem (lib/air.ts) are given
// to it, so that it is tested in Node with two simulated phones sharing the air (test/hello.test.ts). The modem may answer
// later (the native core works on another thread), so that the screen is not held up. No React Native imports.
import { GREETING, MAX_SECONDS, dropsOf, minutesAround, pauseBefore, when, type Air, type Found, type Tune } from './air.ts';
import { fingerprintOf } from './fingerprint.ts';
import { emptyRoster, hear, replayGain, type Roster } from './greeters.ts';

// What the phone's sound side offers (modules/steganoscope-audio).
export type Ears = {
  rate(): number; // what the speaker runs at
  play(pcm: Uint8Array, rate: number): void; // 16-bit mono, queued and played
  playAudible?(pcm: Uint8Array, rate: number): void; // the same, for sound meant to be heard: it follows the media volume
  listen(): void; // starts keeping the last seconds the microphone hears; throws when it may not
  revive?(): void; // starts the microphone again from nothing, whoever else is using it (when something took the sound over and it went dead)
  heard(): { rate: number; samples: Uint8Array };
  stop(): void;
  info?(): string; // how the phone's sound is set up (category, mode, rate, volume, route), for the notes
};

export type Deps = {
  own: Uint8Array; // this phone's key, 33 bytes; what it greets with is its fingerprint
  ears: Ears;
  air: Air; // makes and reads the sound of a greeting
  now(): number; // milliseconds since 1970
  random(): number; // 0 up to 1
  after(ms: number, fn: () => void): () => void; // a timer, and how to cancel it
  changed(roster: Roster): void; // a phone was heard for the first time
  failed(why: string): void; // it cannot run, and has stopped
  note?(what: string, detail: string): void; // what it is doing, step by step, for a build made for measuring
  // A trial, for a build made for measuring: each greeting goes out in the next of these tunes (a band and a level), the reader listens in all of
  // their bands, and the notes say which was sent and which heard. The greetings come every 3 to 6 seconds, and what is heard is played back as
  // usual (the replay is made for the plain band, whichever band it was heard in).
  trial?: Tune[];
  // Keeps what was sent (`sent`, each greeting) and what was heard (`heard`, the recording, every fourth look), as 16-bit mono samples, in one of
  // `slot` files used in turn (12 for what is sent, 3 for what is heard), so that it can be read afterwards on a computer. A failure is ignored.
  dump?(what: 'sent' | 'heard', slot: number, pcm: Uint8Array, rate: number): void;
};

const FIRST_MS = 1500, FIRST_SPREAD = 1500; // the first greeting, after starting
const REPLY_MS = 2000, REPLY_SPREAD = 4000; // an answer to a phone just heard
const POLL_MS = 3000; // how often the recording is looked through
const ON_AIR_MS = 2300; // a greeting lasts about two seconds
const OVERLAP_MS = 3000; // a look reads this much of what came before the last look as well, so that a greeting it cut in two is whole (one lasts about 2.1 s)
const SENT_SLOTS = 12, HEARD_SLOTS = 3, DUMP_EVERY = 4; // files kept for what was sent and heard, and how often the recording is kept
const TRIAL_PAUSE = 3000, TRIAL_SPREAD = 3000;
const TAIL_BYTES = 8192, REVIVE_EVERY_MS = 15000; // the end of the recording that is compared from look to look, and the least time between two restarts

// A greeting as heard: whose fingerprint, how loud it came in, what it was sent with, which app key read it and in which band.
type Heard = { id: Uint8Array; level: number; minute: number; nonce: Uint8Array; hush: number; drop: number };
const heardOf = (f: Found): Heard => ({ id: f.data, level: f.level, minute: f.minute, nonce: f.nonce, hush: f.hush, drop: f.drop });

export class Hello {
  roster: Roster;
  private running = false;
  private cancels: (() => void)[] = [];
  private chirpAt = 0; // when the next greeting is due
  private busyUntil = 0; // until when ours is on the air
  private chirpTimer: (() => void) | null = null;
  private seen = new Map<string, number>(); // chirps already taken in (a phone's fingerprint and the nonce it sent), and when
  private sent = 0; // greetings sent
  private looks = 0; // looks through the recording

  private d: Deps;
  private print: Uint8Array; // the fingerprint of the phone's key, which is what it greets with
  constructor(d: Deps) {
    this.d = d;
    this.print = fingerprintOf(d.own);
    this.roster = emptyRoster(d.own);
  }

  start() {
    if (this.running) return;
    if (!this.d.air.keys) return this.giveUp('this build has no app key');
    try {
      this.d.ears.listen();
    } catch (e) {
      return this.giveUp(String((e as Error)?.message ?? e));
    }
    this.running = true;
    this.d.note?.('started', '');
    this.noteSession();
    this.chirpLater(FIRST_MS + this.d.random() * FIRST_SPREAD);
    this.cancels.push(this.d.after(POLL_MS, () => this.poll()));
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.lastLook = 0; // after a stop the recording is new
    this.looking++; // a look still being read is dropped
    this.chirping++; // and so is a greeting still being made
    for (const c of this.cancels) c();
    this.cancels = [];
    this.chirpTimer?.();
    this.chirpTimer = null;
    this.d.ears.stop();
  }

  private noteSession() {
    try {
      const info = this.d.ears.info?.();
      if (info) this.d.note?.('session', info);
    } catch {
      // not worth stopping for
    }
  }

  private dump(what: 'sent' | 'heard', slot: number, pcm: Uint8Array, rate: number) {
    try {
      this.d.dump?.(what, slot, pcm, rate);
    } catch {
      // what cannot be kept is left out
    }
  }

  // `step` is what was being done, so that a failure says where it happened, not only what the system said.
  private fail(step: string, e: unknown) {
    this.stop();
    this.giveUp(`${step}: ${String((e as Error)?.message ?? e)}`);
  }

  private giveUp(why: string) {
    this.d.note?.('gave up', why);
    this.d.failed(why);
  }

  // Greets at `ms` from now, or just after our own greeting is over if that is later.
  private chirpLater(ms: number) {
    const at = Math.max(this.d.now() + ms, this.busyUntil + 500);
    this.chirpTimer?.();
    this.chirpAt = at;
    this.chirpTimer = this.d.after(at - this.d.now(), () => this.chirp());
  }

  private chirping = 0; // which greeting is being made, so that one that is overtaken by stop() is dropped

  private chirp() {
    this.chirpTimer = null;
    if (!this.running) return;
    const token = ++this.chirping;
    let rate = 0, nonce: Uint8Array, tune: Tune | undefined;
    try {
      rate = this.d.ears.rate();
      nonce = Uint8Array.of(Math.floor(this.d.random() * 256), Math.floor(this.d.random() * 256));
      tune = this.d.trial?.length ? this.d.trial[this.sent % this.d.trial.length] : undefined;
    } catch (e) {
      return this.fail('speaker rate', e);
    }
    const minute = Math.floor(this.d.now() / 60000), at = tune;
    when(
      () => this.d.air.make(GREETING, this.print, minute, nonce, rate, at),
      pcm => { if (this.running && token === this.chirping) this.onAir(pcm, rate, at); },
      e => { if (this.running && token === this.chirping) this.fail('making the sound', e); },
    );
  }

  // The sound of our greeting is made: it is played, and the next is set up.
  private onAir(pcm: Uint8Array, rate: number, tune: Tune | undefined) {
    let step = 'playing';
    try {
      this.busyUntil = this.d.now() + ON_AIR_MS;
      this.d.ears.play(pcm, rate);
      step = 'noting';
      this.d.note?.('chirped', tune ? `${rate} Hz, drop ${tune.drop} Hz, level ${tune.level}` : `${rate} Hz`);
      this.dump('sent', this.sent % SENT_SLOTS, pcm, rate);
      if (++this.sent === 1) this.noteSession();
    } catch (e) {
      return this.fail(step, e);
    }
    this.chirpLater(this.d.trial?.length ? TRIAL_PAUSE + this.d.random() * TRIAL_SPREAD : pauseBefore(this.d.random()));
  }

  private lastLook = 0; // when the last look began, or 0 before the first
  private looking = 0; // which look at the recording is being read, so that one that is overtaken by stop() is dropped
  private samples = 0; // what the look being read has: samples and the rate they were taken at, for the note
  private rate = 0;

  private tail: Uint8Array | null = null; // the end of the recording at the last look
  private revivedAt = 0;

  // A microphone that another sound user has taken the session from goes on giving the same last seconds, which is not what a room sounds like:
  // the end of the recording is the same as at the last look. Digital silence is not taken for it.
  private stale(samples: Uint8Array): boolean {
    if (samples.length < TAIL_BYTES) { this.tail = null; return false; }
    const now = samples.slice(samples.length - TAIL_BYTES), before = this.tail;
    this.tail = now;
    if (!before || this.d.now() - this.revivedAt < REVIVE_EVERY_MS) return false;
    let same = true, silent = true;
    for (let i = 0; i < TAIL_BYTES; i++) { if (now[i] !== before[i]) { same = false; break; } if (now[i] !== 0) silent = false; }
    return same && !silent;
  }

  private revive() {
    this.revivedAt = this.d.now();
    this.tail = null;
    this.lastLook = 0;
    this.d.note?.('restarted', 'the microphone gave the same sound twice');
    try {
      if (this.d.ears.revive) this.d.ears.revive();
      else { this.d.ears.stop(); this.d.ears.listen(); }
    } catch (e) {
      return this.fail('listening again', e);
    }
    this.cancels.push(this.d.after(POLL_MS, () => this.poll()));
  }

  private poll() {
    if (!this.running) return;
    this.cancels = [];
    const began = this.d.now(), look = ++this.looking;
    let kept: Uint8Array, rate: number;
    try {
      const heard = this.d.ears.heard();
      rate = heard.rate;
      if (this.stale(heard.samples)) return this.revive();
      if (this.d.dump && ++this.looks % DUMP_EVERY === 0) this.dump('heard', (this.looks / DUMP_EVERY - 1) % HEARD_SLOTS, heard.samples, rate);
      // Only what came in since the last look (and what the greeting it may have cut needs) is read; the first look reads all there is.
      const fresh = this.lastLook ? Math.min(heard.samples.length >> 1, Math.ceil((rate * (began - this.lastLook + OVERLAP_MS)) / 1000)) : heard.samples.length >> 1;
      this.lastLook = began;
      kept = heard.samples.subarray(heard.samples.length - fresh * 2);
      this.samples = fresh; this.rate = rate;
    } catch {
      // what the microphone gave could not be read: left, and tried again with the next
      return this.settle(null, began);
    }
    const drops = this.d.trial?.length ? dropsOf(this.d.trial) : [0];
    when(
      () => this.d.air.read(kept, rate, minutesAround(this.d.now()), [GREETING], drops),
      found => { if (this.running && look === this.looking) this.settle(found.map(heardOf), began); },
      () => { if (this.running && look === this.looking) this.settle(null, began); },
    );
  }

  // What a look at the recording found (`null`: it could not be read), and then the next look is set up.
  private settle(heard: Heard[] | null, began: number) {
    let news = false;
    try {
      if (heard) {
        this.d.note?.('listened', `${this.samples} samples at ${this.rate} Hz, ${heard.length} ${heard.length === 1 ? 'chirp' : 'chirps'}`);
        for (const h of heard) {
          const now = this.d.now(), name = `${h.id.join(',')}:${h.nonce[0]},${h.nonce[1]}`;
          // The same chirp is in the recording for as long as it is kept, and is looked at again at each poll: it counts once.
          for (const [k, at] of this.seen) if (now - at > MAX_SECONDS * 1000) this.seen.delete(k);
          if (this.seen.has(name)) continue;
          this.seen.set(name, now);
          const own = h.id.every((v, i) => v === this.print[i]);
          this.d.note?.('heard', own ? 'itself' : `${Array.from(h.id.slice(0, 4), b => b.toString(16).padStart(2, '0')).join('')} at level ${h.level}${this.d.trial?.length ? `, drop ${h.drop} Hz` : ''}`);
          if (own) continue; // the phone's own, heard by its own microphone
          const before = this.roster.greeters.find(g => g.print.length === h.id.length && g.print.every((v, i) => v === h.id[i]));
          this.roster = hear(this.roster, h.id, now, h.level);
          if (!before && this.roster.greeters.some(g => g.print.every((v, i) => v === h.id[i]))) news = true;
          // Every chirp is played back lower, as loud as it came in, so that it is heard as it comes.
          try {
            const rate = this.d.ears.rate(), gain = replayGain(h.level);
            when(
              () => this.d.air.replay(GREETING, h.id, h.minute, h.nonce, h.hush, rate, gain),
              pcm => {
                try {
                  if (!this.running) return;
                  if (!this.d.ears.playAudible) return this.d.note?.('replay failed', 'this phone cannot play sound for the ear');
                  this.d.ears.playAudible(pcm, rate);
                  this.d.note?.('replayed', `${pcm.length >> 1} samples at ${rate} Hz, gain ${gain.toFixed(2)}`);
                } catch (e) { this.d.note?.('replay failed', `playing: ${(e as Error)?.message ?? e}`); }
              },
              e => { this.d.note?.('replay failed', `making: ${(e as Error)?.message ?? e}`); },
            );
          } catch (e) {
            this.d.note?.('replay failed', `asking: ${(e as Error)?.message ?? e}`);
          }
        }
      }
    } catch {
      // a greeting that cannot be taken in is left out
    }
    this.d.note?.('worked', `${this.d.now() - began} ms`);
    if (news) {
      this.d.changed(this.roster);
      const soon = REPLY_MS + this.d.random() * REPLY_SPREAD;
      if (this.d.now() + soon < this.chirpAt) this.chirpLater(soon);
    }
    this.cancels.push(this.d.after(POLL_MS, () => this.poll()));
  }
}
