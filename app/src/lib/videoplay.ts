// The clock of a received clip: which second is on the screen and which of its pictures, going on from second to second
// as they have arrived. Starting, waiting for a second that is missing and leaving a short hole out follow the rules of
// sound (lib/buffering.ts, lib/playorder.ts). It knows nothing of sound or drawing: the player (components/useVideo.ts) says
// what time it is and what has arrived. No React Native imports, so it is tested in Node (test/videoplay.test.ts).
import { Arrivals, enough, pastHole } from './buffering.ts';
import { nextPiece } from './playorder.ts';
import type { Item } from './receive.ts';

// A second of a clip, in milliseconds: the length of a group (src/lib/videogroup.ts).
export const GROUP_MS = 1024;

// `group` is null before it has started. `entered` is a second that began with this call, once, for the player to start
// its sound at; `waiting` is true until it has started and while it holds a last picture for a second that has not come.
export type Shown = { group: number | null; frame: number; waiting: boolean; entered: number | null };

export class Player {
  private group: number | null = null;
  private began = 0;       // when the second on the screen began, by the clock the player is given
  private last = 0;        // the time of the last call
  private played = 0;      // seconds started since the beginning, to know how many are left of the first round
  private missingSince = 0;
  private waited = false;  // it ran dry and is going on again
  private readonly arrivals = new Arrivals();

  private readonly frames: number;
  constructor(frames: number) { this.frames = frames; }

  private show(now: number, entered: number | null, wait: boolean): Shown {
    if (this.group === null) return { group: null, frame: 0, waiting: true, entered: null };
    const frame = Math.max(0, Math.min(this.frames - 1, Math.floor((now - this.began) / (GROUP_MS / this.frames))));
    return { group: this.group, frame, waiting: wait, entered };
  }

  private enter(group: number, at: number, now: number): Shown {
    this.group = group; this.began = at; this.played++; this.missingSince = 0; this.waited = false;
    return this.show(now, group, false);
  }

  tick(now: number, { parts, first }: Pick<Item, 'parts' | 'first'>, held: boolean): Shown {
    const dt = now - this.last;
    this.last = now;
    if (held) { if (this.group !== null) this.began += dt; return this.show(now, null, false); }
    this.arrivals.note(parts, now);
    const rate = this.arrivals.rate(now), item = { parts, first } as Item;
    if (this.group === null) {
      const next = nextPiece(null, item);
      if (next !== null && enough(parts, next, Math.max(0, parts.length - this.played), rate, GROUP_MS)) return this.enter(next, now, now);
      return this.show(now, null, true);
    }
    if (now - this.began < GROUP_MS) return this.show(now, null, false);
    // The second has played out: the next one, if it is here.
    let next = nextPiece(this.group, item), skipped = false;
    if (next === null) {
      if (!this.missingSince) this.missingSince = now;
      this.waited = true;
      next = pastHole(parts, this.group, now - this.missingSince);
      skipped = next !== null;
    }
    if (next !== null && (skipped || !this.waited || enough(parts, next, Math.max(0, parts.length - this.played), rate, GROUP_MS))) {
      return this.enter(next, this.waited ? now : this.began + GROUP_MS, now);
    }
    return this.show(now, null, true);
  }

  // Goes to `group` at once, as when it is dragged to.
  jump(group: number, now: number): Shown {
    this.last = now;
    this.played = 1;
    this.group = group; this.began = now; this.missingSince = 0; this.waited = false;
    return this.show(now, group, false);
  }
}

// The seconds worth decoding now: `from` and the `ahead` after it, going round the end, of those that are here.
export function decodeWindow(parts: (Uint8Array | undefined)[], from: number, ahead: number): number[] {
  const n = parts.length, out: number[] = [];
  for (let d = 0; d <= ahead && d < n; d++) { const k = (from + d) % n; if (parts[k]) out.push(k); }
  return out;
}
