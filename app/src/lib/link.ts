// Feedback, running: the two ends of it. A sending phone listens for the frames of readers (lib/feedback.ts), hands them to the rules that
// decide what to do (lib/adapt.ts), plays what it accepted back where people can hear it, and tells its screen what changed. A reading phone
// binds itself to the broadcast it is reading and then says what its own rules (lib/reader.ts) ask for. The sound side, the clock and the
// timers are given to them, so that they are tested in Node with simulated phones sharing the air (test/link.test.ts). No React Native imports.
import { MAX_SECONDS, fromPcm16, minutesAround, toPcm16, type Hush } from './chirp.ts';
import type { Adapt, Range } from './adapt.ts';
import { hearFrames, replayFrame, sendFrame, WORD, type Frame, type HeardFrame } from './feedback.ts';
import { replayGain } from './greeters.ts';
import type { Ears } from './hello.ts';
import type { Reader } from './reader.ts';

// What a sender tells its screen: which phone (by fingerprint, so that its creature can say it) and what it said.
export type LinkKind = 'slower' | 'lessDense' | 'faster' | 'moreDense' | 'missed' | 'began' | 'allReceived';
export type LinkEvent = { kind: LinkKind; alias: Uint8Array };

const POLL_MS = 1000; // how often the recording is looked through
const LISTEN_S = 6; // and how much of it: a frame is under four seconds long
const BIND_ON_AIR_MS = 3600, SHORT_ON_AIR_MS = 1500; // how long ours is on the air, with a little to spare
const BIND_EVERY_MS = 50_000, BIND_SPREAD_MS = 20_000; // a reader binds again about every minute

const WORDS: Record<number, LinkKind> = {
  [WORD.SLOWER]: 'slower', [WORD.LESS_DENSE]: 'lessDense', [WORD.FASTER]: 'faster', [WORD.MORE_DENSE]: 'moreDense', [WORD.ALL_RECEIVED]: 'allReceived',
};

// The last seconds of what the microphone gave, as samples.
function recent(ears: Ears): { rate: number; pcm: Float32Array } {
  const { rate, samples } = ears.heard();
  const keep = Math.floor(LISTEN_S * rate) * 2;
  return { rate, pcm: fromPcm16(samples.length > keep ? samples.subarray(samples.length - keep) : samples) };
}

// A frame is the same one as long as its sound is in the recording: it counts once.
class Seen {
  private at = new Map<string, number>();
  fresh(h: HeardFrame, now: number): boolean {
    for (const [k, t] of this.at) if (now - t > MAX_SECONDS * 1000) this.at.delete(k);
    const f = h.frame, key = `${f.kind}:${JSON.stringify(f, (_, v) => (v instanceof Uint8Array ? Array.from(v) : v))}:${Array.from(h.nonce)}`;
    if (this.at.has(key)) return false;
    this.at.set(key, now);
    return true;
  }
}

export type SenderDeps = {
  ears: Ears;
  hushes: Hush[];
  adapt: Adapt;
  now(): number;
  after(ms: number, fn: () => void): () => void;
  levels(speed: number, density: number): void; // the notches to send at changed
  order(first: Range[], replay: number[]): void; // pieces to send first, and points (0 to 255, a share of the loop) to replay up to
  event(e: LinkEvent): void;
  failed(why: string): void;
};

export class SenderLink {
  private running = false;
  private cancel: (() => void) | null = null;
  private seen = new Seen();
  private last: [number, number] = [0, 0];
  private d: SenderDeps;
  constructor(d: SenderDeps) { this.d = d; }

  start() {
    if (this.running) return;
    try {
      this.d.ears.listen();
    } catch (e) {
      return this.d.failed(String((e as Error)?.message ?? e));
    }
    this.running = true;
    this.last = [this.d.adapt.level('speed'), this.d.adapt.level('density')];
    this.cancel = this.d.after(POLL_MS, () => this.poll());
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.cancel?.();
    this.cancel = null;
    this.d.ears.stop();
  }

  private poll() {
    if (!this.running) return;
    this.cancel = null;
    const { adapt, ears, hushes } = this.d, first: Range[] = [], replay: number[] = [];
    try {
      const { rate, pcm } = recent(ears);
      for (const h of hearFrames(pcm, rate, minutesAround(this.d.now()), hushes)) {
        const now = this.d.now();
        if (!this.seen.fresh(h, now)) continue;
        const f = h.frame;
        if (!adapt.hear(f, now)) continue;
        try {
          ears.playAudible?.(toPcm16(replayFrame(f, h.minute, h.nonce, hushes[h.hush], ears.rate(), replayGain(h.level))), ears.rate());
        } catch {
          // a replay that cannot be played is left out
        }
        const alias = f.kind === 'bind' ? f.alias : adapt.who(f.handle, now);
        if (f.kind === 'bind') {
          const r = adapt.takeReplay();
          if (r.length) { replay.push(...r); if (alias) this.d.event({ kind: 'began', alias }); }
        } else if (alias) {
          if (f.kind === 'missed') this.d.event({ kind: 'missed', alias });
          else if (WORDS[f.word]) this.d.event({ kind: WORDS[f.word], alias });
        }
      }
    } catch {
      // what the microphone gave could not be read: left, and tried again with the next
    }
    adapt.tick(this.d.now());
    first.push(...adapt.takeMissed());
    const speed = adapt.level('speed'), density = adapt.level('density');
    if (speed !== this.last[0] || density !== this.last[1]) { this.last = [speed, density]; this.d.levels(speed, density); }
    if (first.length || replay.length) this.d.order(first, replay);
    this.cancel = this.d.after(POLL_MS, () => this.poll());
  }
}

export type ReaderDeps = {
  ears: Ears;
  hushes: Hush[];
  reader: Reader;
  now(): number;
  after(ms: number, fn: () => void): () => void;
  random(): number; // 0 up to 1
  transfer: Uint8Array; // the first four bytes of the identifier of the broadcast being read
  alias: Uint8Array; // this phone's nickname: the first two bytes of its fingerprint
  fresh(): number | null; // the low bits of the number of a code read in the last seconds, or none
  started(): number; // 0 to 255: where in the loop this phone began reading
  event(kind: string): void; // what it just said, for its screen
  failed(why: string): void;
};

export class ReaderLink {
  private running = false;
  private cancel: (() => void) | null = null;
  private seen = new Seen();
  private handle: number;
  private bound = false;
  private bindAt = 0; // when to bind next
  private busyUntil = 0;
  private d: ReaderDeps;
  constructor(d: ReaderDeps) { this.d = d; this.handle = Math.floor(d.random() * 65536); }

  start() {
    if (this.running) return;
    try {
      this.d.ears.listen();
    } catch (e) {
      return this.d.failed(String((e as Error)?.message ?? e));
    }
    this.running = true;
    this.cancel = this.d.after(POLL_MS, () => this.tick());
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.cancel?.();
    this.cancel = null;
    this.d.ears.stop();
  }

  private send(f: Frame, ms: number) {
    const now = this.d.now(), rate = this.d.ears.rate();
    const nonce = Uint8Array.from({ length: f.kind === 'bind' ? 2 : 1 }, () => Math.floor(this.d.random() * 256));
    this.d.ears.play(toPcm16(sendFrame(f, Math.floor(now / 60000), nonce, this.d.hushes[0], rate)), rate);
    this.busyUntil = now + ms;
  }

  private tick() {
    if (!this.running) return;
    this.cancel = null;
    const d = this.d;
    try {
      // What other readers say is heard, so that the same thing is not said at once by everyone.
      const { rate, pcm } = recent(d.ears);
      for (const h of hearFrames(pcm, rate, minutesAround(d.now()), d.hushes)) {
        if (!this.seen.fresh(h, d.now())) continue;
        if (h.frame.kind === 'word' && h.frame.handle !== this.handle >> 8) d.reader.heard(h.frame.word, d.now());
      }
      const now = d.now();
      if (now >= this.busyUntil) {
        const fresh = d.fresh();
        if ((!this.bound || now >= this.bindAt) && fresh !== null) {
          this.send({ kind: 'bind', transfer: d.transfer, alias: d.alias, handle: this.handle, fresh, started: d.started() }, BIND_ON_AIR_MS);
          this.bound = true;
          this.bindAt = now + BIND_EVERY_MS + d.random() * BIND_SPREAD_MS;
        } else if (this.bound) {
          const c = d.reader.next(now);
          if (c) {
            const f: Frame = c.kind === 'word' ? { kind: 'word', handle: this.handle >> 8, word: c.word } : { kind: 'missed', handle: this.handle >> 8, start: c.start, length: c.length };
            this.send(f, SHORT_ON_AIR_MS);
            d.event(c.kind === 'missed' ? 'missed' : WORDS[c.word] ?? 'word');
          }
        }
      }
    } catch (e) {
      this.stop();
      return d.failed(String((e as Error)?.message ?? e));
    }
    this.cancel = d.after(POLL_MS, () => this.tick());
  }
}
