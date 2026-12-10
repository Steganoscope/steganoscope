// When received sound may start or go on: the play head stays behind the front of what has arrived, so that it
// does not run into a piece that is not there yet. A missing piece is waited for, never skipped. No React Native
// imports, so it is tested in Node (test/buffering.test.ts).

// Pieces kept ahead of the play head beyond what the arrival rate asks for.
export const MARGIN = 1;

// How far back arrivals count towards the rate, in milliseconds.
const WINDOW = 8000;

// How many pieces are in a row from `from`, going round the end.
export function ahead(parts: (Uint8Array | undefined)[], from: number): number {
  const n = parts.length;
  let run = 0;
  while (run < n && parts[(from + run) % n]) run++;
  return run;
}

// Times the arrival of pieces, to know how fast they come.
export class Arrivals {
  private seen = new Set<number>();
  private times: number[] = [];
  private since: number | null = null;

  // Call with the pieces held so far, as often as is convenient; a piece is counted once, at the first call that sees it.
  note(parts: (Uint8Array | undefined)[], now: number) {
    if (this.since === null) this.since = now;
    parts.forEach((p, i) => { if (p && !this.seen.has(i)) { this.seen.add(i); this.times.push(now); } });
  }

  get count() { return this.times.length; }

  // Pieces a second over the last few seconds (or since the first call, if that is more recent). At least a second is
  // counted, so that one early piece does not look like a flood.
  rate(now: number): number {
    const from = Math.max(now - WINDOW, this.since ?? now);
    const here = this.times.filter(t => t > now - WINDOW).length;
    return here / (Math.max(now - from, 1000) / 1000);
  }
}

// Whether to play on from `from`, when `remaining` pieces are still to be played before everything has been heard
// once, `rate` pieces a second are arriving, and a piece plays for `pieceMs`. If they come in faster than they play,
// only a piece and the margin are needed; if slower, a lead of the share of what is left that will not have arrived by
// the time it is wanted. All of it in hand is always enough.
export function enough(parts: (Uint8Array | undefined)[], from: number, remaining: number, rate: number, pieceMs: number): boolean {
  const run = ahead(parts, from);
  if (run >= remaining) return true;
  const lead = remaining * Math.max(0, 1 - rate * (pieceMs / 1000));
  return run >= Math.max(Math.ceil(lead), 1) + MARGIN;
}
