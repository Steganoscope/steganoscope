// What a sending phone remembers of the codes it showed: which broadcast this is (the first four bytes of its identifier, as a reading phone
// names it in a bind) and the last numbers it showed, so that a bind can be checked against a code that was on the screen a moment ago.
// Time is in milliseconds. No React Native imports, so it is tested in Node (test/wiring.test.ts).
import { codeOf, transferOf } from './reader.ts';

export const KEEP_MS = 10_000; // a code counts as shown a moment ago for this long
const MAX = 1024; // at most this many are kept

export class Recent {
  private shown: { t: number; low: number }[] = [];
  private id: string | null = null;

  // A code was made for the screen.
  note(raw: string, t: number) {
    const c = codeOf(raw);
    if (!c) return;
    this.id = c.id;
    this.shown.push({ t, low: c.seed % 256 });
    if (this.shown.length > MAX) this.shown.splice(0, this.shown.length - MAX);
  }

  transfer(): Uint8Array | null { return this.id === null ? null : transferOf(this.id); }

  // Whether a code whose number ends in these eight bits was shown a moment ago.
  has(low: number, t: number): boolean { return this.shown.some(s => s.low === low && t - s.t <= KEEP_MS); }

  size(): number { return this.shown.length; }
}
