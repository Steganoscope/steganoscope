// What a reading phone takes from the camera to run feedback: every string the camera reads of the broadcast being received goes to the
// rules in lib/reader.ts, and the phone remembers the number of the last code (which a sender can check against what it showed) and where
// in the loop it began. Time is in milliseconds. No React Native imports, so it is tested in Node (test/wiring.test.ts).
import { codeOf, transferOf, type Reader } from './reader.ts';

export const FRESH_MS = 5000; // a code read this recently is "just read"

export class Scans {
  private reader: Reader;
  private id: string;
  private low: { t: number; low: number } | null = null;

  constructor(reader: Reader, id: string) { this.reader = reader; this.id = id; }

  // A string the camera read.
  scan(raw: string, t: number) {
    const c = codeOf(raw);
    if (!c || c.id !== this.id) return;
    this.reader.scan(t, c);
    this.low = { t, low: c.seed % 256 };
  }

  transfer(): Uint8Array | null { return transferOf(this.id); }

  // The last eight bits of the number of a code read in the last seconds, or none.
  fresh(t: number): number | null { return this.low && t - this.low.t <= FRESH_MS ? this.low.low : null; }

  // Where in the loop this phone began reading, from 0 (the start) to 255 (the end), from the piece that came first.
  started(item: { first: number; parts: unknown[] }): number {
    const n = item.parts.length;
    return n > 0 ? Math.max(0, Math.min(255, Math.floor((item.first * 256) / n))) : 0;
  }
}
