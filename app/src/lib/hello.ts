// The greeting, running: a phone listens for the ultrasound greetings of others (lib/chirp.ts), sends its own key now
// and then, and answers a phone it has just heard for the first time, so that a newcomer sees the others soon. Who is
// there is kept in a roster (lib/greeters.ts). The sound side, the clock, the timers and the keyed stream are given
// to it, so that it is tested in Node with two simulated phones sharing the air (test/hello.test.ts). No React Native
// imports.
import { decodeLevels, encode, fromPcm16, minutesAround, pauseBefore, toPcm16, type Hush } from './chirp.ts';
import { emptyRoster, hear, type Roster } from './greeters.ts';

// What the phone's sound side offers (modules/steganoscope-audio).
export type Ears = {
  rate(): number; // what the speaker runs at
  play(pcm: Uint8Array, rate: number): void; // 16-bit mono, queued and played
  listen(): void; // starts keeping the last seconds the microphone hears; throws when it may not
  heard(): { rate: number; samples: Uint8Array };
  stop(): void;
};

export type Deps = {
  own: Uint8Array; // this phone's key, 33 bytes
  ears: Ears;
  hushes: Hush[]; // the keyed streams of the app keys this build holds
  now(): number; // milliseconds since 1970
  random(): number; // 0 up to 1
  after(ms: number, fn: () => void): () => void; // a timer, and how to cancel it
  changed(roster: Roster): void; // a phone was heard for the first time
  failed(why: string): void; // it cannot run, and has stopped
};

const FIRST_MS = 1500, FIRST_SPREAD = 1500; // the first greeting, after starting
const REPLY_MS = 2000, REPLY_SPREAD = 4000; // an answer to a phone just heard
const POLL_MS = 3000; // how often the recording is looked through
const ON_AIR_MS = 6500; // a greeting lasts about this long
const SAME_MS = 10_000; // hearing the same phone again within this is the same greeting, heard twice

export class Hello {
  roster: Roster;
  private running = false;
  private cancels: (() => void)[] = [];
  private chirpAt = 0; // when the next greeting is due
  private busyUntil = 0; // until when ours is on the air
  private chirpTimer: (() => void) | null = null;

  private d: Deps;
  constructor(d: Deps) {
    this.d = d;
    this.roster = emptyRoster(d.own);
  }

  start() {
    if (this.running) return;
    if (!this.d.hushes.length) return this.d.failed('this build has no app key');
    try {
      this.d.ears.listen();
    } catch (e) {
      return this.d.failed(String((e as Error)?.message ?? e));
    }
    this.running = true;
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
    this.d.failed(String((e as Error)?.message ?? e));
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
      const sound = encode(this.d.own, Math.floor(now / 60000), nonce, this.d.hushes[0], rate);
      this.busyUntil = now + ON_AIR_MS;
      this.d.ears.play(toPcm16(sound), rate);
    } catch (e) {
      return this.fail(e);
    }
    this.chirpLater(pauseBefore(this.d.random()));
  }

  private poll() {
    if (!this.running) return;
    this.cancels = [];
    let news = false;
    try {
      const { rate, samples } = this.d.ears.heard();
      const heard = decodeLevels(fromPcm16(samples), rate, minutesAround(this.d.now()), this.d.hushes);
      for (const { key, level } of heard) {
        const now = this.d.now(), before = this.roster.greeters.find(g => g.key.length === key.length && g.key.every((v, i) => v === key[i]));
        if (before && now - before.last < SAME_MS) continue;
        this.roster = hear(this.roster, key, now, level);
        if (!before && this.roster.greeters.some(g => g.key.every((v, i) => v === key[i]))) news = true;
      }
    } catch {
      // what the microphone gave could not be read: left, and tried again with the next
    }
    if (news) {
      this.d.changed(this.roster);
      const soon = REPLY_MS + this.d.random() * REPLY_SPREAD;
      if (this.d.now() + soon < this.chirpAt) this.chirpLater(soon);
    }
    this.cancels.push(this.d.after(POLL_MS, () => this.poll()));
  }
}
