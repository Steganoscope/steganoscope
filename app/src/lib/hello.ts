// The greeting, running: a phone listens for the ultrasound greetings of others (lib/chirp.ts), sends its own fingerprint now
// and then, and answers a phone it has just heard for the first time, so that a newcomer sees the others soon. Who is
// there is kept in a roster (lib/greeters.ts). The sound side, the clock, the timers and the keyed stream are given
// to it, so that it is tested in Node with two simulated phones sharing the air (test/hello.test.ts). No React Native
// imports.
import { MAX_SECONDS, decodeLevels, encode, fromPcm16, minutesAround, pauseBefore, replay, toPcm16, type Hush } from './chirp.ts';
import { fingerprintOf } from './fingerprint.ts';
import { emptyRoster, hear, replayGain, type Roster } from './greeters.ts';

// What the phone's sound side offers (modules/steganoscope-audio).
export type Ears = {
  rate(): number; // what the speaker runs at
  play(pcm: Uint8Array, rate: number): void; // 16-bit mono, queued and played
  playAudible?(pcm: Uint8Array, rate: number): void; // the same, for sound meant to be heard: it follows the silent switch
  listen(): void; // starts keeping the last seconds the microphone hears; throws when it may not
  heard(): { rate: number; samples: Uint8Array };
  stop(): void;
};

export type Deps = {
  own: Uint8Array; // this phone's key, 33 bytes; what it greets with is its fingerprint
  ears: Ears;
  hushes: Hush[]; // the keyed streams of the app keys this build holds
  now(): number; // milliseconds since 1970
  random(): number; // 0 up to 1
  after(ms: number, fn: () => void): () => void; // a timer, and how to cancel it
  changed(roster: Roster): void; // a phone was heard for the first time
  failed(why: string): void; // it cannot run, and has stopped
  note?(what: string, detail: string): void; // what it is doing, step by step, for a build made for measuring
};

const FIRST_MS = 1500, FIRST_SPREAD = 1500; // the first greeting, after starting
const REPLY_MS = 2000, REPLY_SPREAD = 4000; // an answer to a phone just heard
const POLL_MS = 3000; // how often the recording is looked through
const ON_AIR_MS = 2300; // a greeting lasts about two seconds

export class Hello {
  roster: Roster;
  private running = false;
  private cancels: (() => void)[] = [];
  private chirpAt = 0; // when the next greeting is due
  private busyUntil = 0; // until when ours is on the air
  private chirpTimer: (() => void) | null = null;
  private seen = new Map<string, number>(); // chirps already taken in (a phone's fingerprint and the nonce it sent), and when

  private d: Deps;
  private print: Uint8Array; // the fingerprint of the phone's key, which is what it greets with
  constructor(d: Deps) {
    this.d = d;
    this.print = fingerprintOf(d.own);
    this.roster = emptyRoster(d.own);
  }

  start() {
    if (this.running) return;
    if (!this.d.hushes.length) return this.giveUp('this build has no app key');
    try {
      this.d.ears.listen();
    } catch (e) {
      return this.giveUp(String((e as Error)?.message ?? e));
    }
    this.running = true;
    this.d.note?.('started', '');
    this.chirpLater(FIRST_MS + this.d.random() * FIRST_SPREAD);
    this.cancels.push(this.d.after(POLL_MS, () => this.poll()));
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    for (const c of this.cancels) c();
    this.cancels = [];
    this.chirpTimer?.();
    this.chirpTimer = null;
    this.d.ears.stop();
  }

  private fail(e: unknown) {
    this.stop();
    this.giveUp(String((e as Error)?.message ?? e));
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

  private chirp() {
    this.chirpTimer = null;
    if (!this.running) return;
    try {
      const now = this.d.now(), rate = this.d.ears.rate(), nonce = Uint8Array.of(Math.floor(this.d.random() * 256), Math.floor(this.d.random() * 256));
      const sound = encode(this.print, Math.floor(now / 60000), nonce, this.d.hushes[0], rate);
      this.busyUntil = now + ON_AIR_MS;
      this.d.ears.play(toPcm16(sound), rate);
      this.d.note?.('chirped', `${rate} Hz`);
    } catch (e) {
      return this.fail(e);
    }
    this.chirpLater(pauseBefore(this.d.random()));
  }

  private poll() {
    if (!this.running) return;
    this.cancels = [];
    const began = this.d.now();
    let news = false;
    try {
      const { rate, samples } = this.d.ears.heard();
      const heard = decodeLevels(fromPcm16(samples), rate, minutesAround(this.d.now()), this.d.hushes);
      this.d.note?.('listened', `${samples.length / 2} samples at ${rate} Hz, ${heard.length} ${heard.length === 1 ? 'chirp' : 'chirps'}`);
      for (const h of heard) {
        const now = this.d.now(), name = `${h.id.join(',')}:${h.nonce[0]},${h.nonce[1]}`;
        // The same chirp is in the recording for as long as it is kept, and is looked at again at each poll: it counts once.
        for (const [k, at] of this.seen) if (now - at > MAX_SECONDS * 1000) this.seen.delete(k);
        if (this.seen.has(name)) continue;
        this.seen.set(name, now);
        const own = h.id.every((v, i) => v === this.print[i]);
        this.d.note?.('heard', own ? 'itself' : `${Array.from(h.id.slice(0, 4), b => b.toString(16).padStart(2, '0')).join('')} at level ${h.level}`);
        if (own) continue; // the phone's own, heard by its own microphone
        const before = this.roster.greeters.find(g => g.print.length === h.id.length && g.print.every((v, i) => v === h.id[i]));
        this.roster = hear(this.roster, h.id, now, h.level);
        if (!before && this.roster.greeters.some(g => g.print.every((v, i) => v === h.id[i]))) news = true;
        // Every chirp is played back lower, as loud as it came in, so that it is heard as it comes.
        try {
          const rate = this.d.ears.rate();
          this.d.ears.playAudible?.(toPcm16(replay(h.id, h.minute, h.nonce, this.d.hushes[h.hush], rate, replayGain(h.level))), rate);
        } catch {
          // a replay that cannot be played is left out; the greeting goes on
        }
      }
    } catch {
      // what the microphone gave could not be read: left, and tried again with the next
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
