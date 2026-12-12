// Feedback, running: the two ends of it. A sending phone listens for the frames of readers (lib/feedback.ts), hands them to the rules that
// decide what to do (lib/adapt.ts), plays what it accepted back where people can hear it, and tells its screen what changed. A reading phone
// binds itself to the broadcast it is reading and then says what its own rules (lib/reader.ts) ask for. The sound side, the clock and the
// timers are given to them, so that they are tested in Node with simulated phones sharing the air (test/link.test.ts). The modem (lib/air.ts) may
// answer later: the native core makes and reads the sound on another thread. No React Native imports.
import { MAX_SECONDS, minutesAround, when, type Air } from './air.ts';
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

// The last seconds of what the microphone gave, as 16-bit samples.
function recent(ears: Ears): { rate: number; samples: Uint8Array } {
  const { rate, samples } = ears.heard();
  const keep = Math.floor(LISTEN_S * rate) * 2;
  return { rate, samples: samples.length > keep ? samples.subarray(samples.length - keep) : samples };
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
  air: Air;
  adapt: Adapt;
  now(): number;
  after(ms: number, fn: () => void): () => void;
  levels(speed: number, density: number): void; // the notches to send at changed
  order(first: Range[], replay: number[]): void; // pieces to send first, and points (0 to 255, a share of the loop) to replay up to
  event(e: LinkEvent): void;
  failed(why: string): void;
  note?(what: string, detail: string): void; // for the log of a build made for measuring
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

  private looking = 0; // which look at the recording is being read, so that one that is overtaken by stop() is dropped

  private poll() {
    if (!this.running) return;
    this.cancel = null;
    const look = ++this.looking;
    const done = (heard: HeardFrame[]) => { if (this.running && look === this.looking) this.take(heard); };
    when(
      () => {
        const { rate, samples } = recent(this.d.ears);
        return hearFrames(this.d.air, samples, rate, minutesAround(this.d.now()));
      },
      done,
      () => done([]), // what the microphone gave could not be read: left, and tried again with the next
    );
  }

  // What was heard in a look: taken in, and the next look set up.
  private take(heard: HeardFrame[]) {
    const { adapt, ears, air } = this.d, first: Range[] = [], replay: number[] = [];
    try {
      for (const h of heard) {
        const now = this.d.now();
        if (!this.seen.fresh(h, now)) continue;
        const f = h.frame;
        const taken = adapt.hear(f, now);
        this.d.note?.('heard', `${f.kind === 'word' ? `word ${WORDS[f.word] ?? f.word}` : f.kind}: ${taken ? 'taken' : `refused, ${adapt.refusal}`}`);
        if (!taken) continue;
        try {
          const rate = ears.rate();
          when(
            () => replayFrame(air, f, h.minute, h.nonce, h.hush, rate, replayGain(h.level)),
            pcm => { try { if (this.running) ears.playAudible?.(pcm, rate); } catch { /* a replay that cannot be played is left out */ } },
            () => { /* a replay that cannot be made is left out */ },
          );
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
      // what was heard could not be taken in: left, and tried again with the next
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
  air: Air;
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
  note?(what: string, detail: string): void; // for the log of a build made for measuring
};

export class ReaderLink {
  private running = false;
  private cancel: (() => void) | null = null;
  private seen = new Seen();
  private handle: number;
  private bound = false;
  private bindAt = 0; // when to bind next
  private busyUntil = 0;
  private waitingNoted = false;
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

  // Says `f`: the sound is made (it may take a moment) and played, and for `ms` the phone counts itself as on the air.
  private send(f: Frame, ms: number) {
    const d = this.d, now = d.now(), rate = d.ears.rate();
    const nonce = Uint8Array.from({ length: f.kind === 'bind' ? 2 : 1 }, () => Math.floor(d.random() * 256));
    this.busyUntil = now + ms;
    d.note?.('said', f.kind === 'bind' ? 'bind' : f.kind === 'missed' ? `missed ${f.start} for ${f.length}` : `word ${WORDS[f.word] ?? f.word}`);
    when(
      () => sendFrame(d.air, f, Math.floor(now / 60000), nonce, rate),
      pcm => { if (!this.running) return; try { d.ears.play(pcm, rate); } catch (e) { this.fail(e); } },
      e => { if (this.running) this.fail(e); },
    );
  }

  private fail(e: unknown) {
    this.stop();
    this.d.failed(String((e as Error)?.message ?? e));
  }

  private looking = 0; // which look at the recording is being read, so that one that is overtaken by stop() is dropped

  private tick() {
    if (!this.running) return;
    this.cancel = null;
    const d = this.d, look = ++this.looking;
    // What other readers say is heard, so that the same thing is not said at once by everyone.
    when(
      () => {
        const { rate, samples } = recent(d.ears);
        return hearFrames(d.air, samples, rate, minutesAround(d.now()));
      },
      heard => { if (this.running && look === this.looking) this.speak(heard); },
      e => { if (this.running && look === this.looking) this.fail(e); },
    );
  }

  private speak(heard: HeardFrame[]) {
    const d = this.d;
    try {
      for (const h of heard) {
        if (!this.seen.fresh(h, d.now())) continue;
        if (h.frame.kind === 'word' && h.frame.handle !== this.handle >> 8) d.reader.heard(h.frame.word, d.now());
      }
      const now = d.now();
      if (now >= this.busyUntil) {
        const fresh = d.fresh();
        if ((!this.bound || now >= this.bindAt) && fresh !== null) {
          this.send({ kind: 'bind', transfer: d.transfer, alias: d.alias, handle: this.handle, fresh, started: d.started() }, BIND_ON_AIR_MS);
          this.bound = true;
          this.waitingNoted = false;
          this.bindAt = now + BIND_EVERY_MS + d.random() * BIND_SPREAD_MS;
        } else if (!this.bound && fresh === null && !this.waitingNoted) {
          this.waitingNoted = true;
          d.note?.('waiting', 'no code read lately');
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
      return this.fail(e);
    }
    if (this.running) this.cancel = d.after(POLL_MS, () => this.tick());
  }
}
