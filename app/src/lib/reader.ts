// What a reading phone says to the sending one (lib/feedback.ts), and when. It watches the codes it reads: a gap in the numbers of one
// unit's symbols is a code that was shown and not read. A few seconds of that is "slower"; if it goes on after the sender has slowed
// down, "less dense", then "slower" again, one after the other (the camera does not say that a code was seen and not decoded, so the two
// cannot be told apart, only tried). After a whole round of the sender, the pieces still missing are named, the first stretch first, one
// command at a time. When everything is here it says so once. At most one command every ten seconds, and none that another phone has just
// said. Time is in milliseconds. No React Native imports, so it is tested in Node (test/reader.test.ts).
import { WORD } from './feedback.ts';

export const WINDOW_MS = 4000; // how much reading is looked at before it counts as poor: one lost code is not a command
export const COMMAND_GAP_MS = 10_000; // at most one command in this time
const SETTLE_MS = 3000; // after a command, the sender needs a moment: what is read in it is not counted
const VIEW_GAP_MS = 3000; // no code of a unit for this long: the code left the view, nothing was "lost"
const POOR = 0.5, MIN_EXPECTED = 6; // half or more of at least this many codes lost
const MAX_LOST_STEP = 50; // one gap is never counted as more lost codes than this
const MAX_RUN = 255; // a missed names at most this many pieces

export type Code = { unit: number; seed: number; symbols: number }; // the unit it belongs to, its first symbol, and how many symbols it carries
export type Command = { kind: 'word'; word: number } | { kind: 'missed'; start: number; length: number };

// What a scanned string is, or null if it is not a code of the protocol: protocol / transfer / unit / unit length / seed / symbols (Base45).
export function codeOf(raw: string): (Code & { id: string }) | null {
  if (typeof raw !== 'string' || raw.length > 20000) return null;
  const f: string[] = [];
  let at = 0;
  for (let i = 0; i < 5; i++) {
    const j = raw.indexOf('/', at);
    if (j < 0) return null;
    f.push(raw.slice(at, j));
    at = j + 1;
  }
  const payload = raw.slice(at), unit = Number(f[2]), len = Number(f[3]), seed = Number(f[4]);
  if (!f[0].startsWith('STG') || !payload.length || !f[1].length) return null;
  if (![unit, seed].every(v => Number.isInteger(v) && v >= 0) || !Number.isInteger(len) || len < 1) return null;
  const k = Math.ceil(len / 100), b = Math.ceil(len / k), bytes = Math.floor((payload.length * 2) / 3);
  return { id: f[1], unit, seed, symbols: Math.max(1, Math.round(bytes / b)) };
}

// The first four bytes of a broadcast's identifier (written as sixteen hexadecimal digits in its codes, in upper case as the core writes them), which is what a bind names it by.
export function transferOf(id: string): Uint8Array | null {
  return /^[0-9a-fA-F]{16}$/.test(id) ? Uint8Array.from({ length: 4 }, (_, i) => parseInt(id.slice(i * 2, i * 2 + 2), 16)) : null;
}

export class Reader {
  private last = new Map<number, { seed: number; t: number }>();
  private events: { t: number; got: number; lost: number }[] = [];
  private since: number | null = null; // when the codes now being counted began
  private lastAt = -Infinity; // when the last command went out
  private lastWord: number | null = null;
  private have: boolean[] = [];
  private latest: number | null = null;
  private round = 0; // how many times the sender has come round to the start since we began
  private named = new Map<number, number>(); // a stretch's first piece, and the round it was last named in
  private said = false; // "all received" was sent
  private others = new Map<number, number>(); // what other phones were heard saying, and when

  // A code was read.
  scan(t: number, c: Code) {
    const p = this.last.get(c.unit);
    let lost = 0;
    if (p && t - p.t <= VIEW_GAP_MS && c.seed > p.seed) lost = Math.min(MAX_LOST_STEP, Math.max(1, Math.round((c.seed - p.seed) / c.symbols)) - 1);
    this.last.set(c.unit, { seed: c.seed, t });
    if (t < this.lastAt + SETTLE_MS) return;
    if (this.since === null) this.since = t;
    this.events.push({ t, got: 1, lost });
  }

  // Which pieces are here now, and which one the sender is at (the last to arrive).
  progress(_t: number, have: boolean[], latest: number) {
    if (this.latest !== null && latest < this.latest) this.round++;
    this.latest = latest;
    this.have = have;
  }

  // Another phone was heard asking for this word.
  heard(word: number, t: number) { this.others.set(word, t); }

  private quiet(word: number, t: number) { const at = this.others.get(word); return at !== undefined && t - at < COMMAND_GAP_MS; }
  private sent(t: number) { this.lastAt = t; }

  // The command to send now, if there is one.
  next(t: number): Command | null {
    if (t - this.lastAt < COMMAND_GAP_MS) return null;
    if (!this.said && this.have.length && this.have.every(Boolean)) {
      this.said = true;
      this.sent(t);
      return { kind: 'word', word: WORD.ALL_RECEIVED };
    }
    this.events = this.events.filter(e => t - e.t <= WINDOW_MS);
    if (this.since !== null && t - this.since >= WINDOW_MS) {
      let got = 0, lost = 0;
      for (const e of this.events) { got += e.got; lost += e.lost; }
      const expected = got + lost;
      if (expected >= MIN_EXPECTED && lost / expected >= POOR) {
        const word = this.lastWord === WORD.SLOWER ? WORD.LESS_DENSE : WORD.SLOWER;
        if (this.quiet(word, t)) return null;
        this.lastWord = word;
        this.events = [];
        this.since = null;
        this.sent(t);
        return { kind: 'word', word };
      }
    }
    if (this.round > 0 && this.have.length && !this.have.every(Boolean)) {
      for (let i = 0; i < this.have.length; i++) {
        if (this.have[i]) continue;
        let n = 1;
        while (i + n < this.have.length && !this.have[i + n] && n < MAX_RUN) n++;
        if (this.named.get(i) !== this.round) {
          this.named.set(i, this.round);
          this.sent(t);
          return { kind: 'missed', start: i, length: n };
        }
        i += n - 1;
      }
    }
    return null;
  }
}
