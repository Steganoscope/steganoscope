// What a sending phone does with the feedback it hears (lib/feedback.ts): it keeps a record of the phones that have bound themselves to this
// broadcast, takes their commands one step at a time and never past what the user set, and keeps lists of the pieces to send first and of the
// points to replay from. It decides nothing about sound or screens: the caller says what it heard and when, and asks what to send. Time is
// in milliseconds from any clock that only goes forward. No React Native imports, so it is tested in Node (test/adapt.test.ts).
import { WORD, type Frame } from './feedback.ts';

export const STEP_DOWN_MS = 10_000; // a setting is lowered at most this often
export const STEP_UP_MS = 60_000; // and raised at most this often
export const VOTE_MS = 30_000; // a command counts this long
export const BINDING_MS = 150_000; // a reader that has said nothing for this long is forgotten (they bind again about every minute)
export const MIN_LOOP_S = 20; // a loop shorter than this is not replayed for a joiner: the next round is soon enough
export const MAX_QUEUE = 64; // ranges of missed pieces kept at once

export type Axis = 'speed' | 'density';
export type Setting = { set: number; min: number }; // the notch the user chose, and the lowest one there is
export type Own = {
  transfer: Uint8Array; // the first four bytes of this broadcast's identifier
  pieces: number; // how many pieces the broadcast has
  loop: number; // how many seconds one loop takes
  greeted(alias: Uint8Array): boolean; // a phone whose fingerprint starts with this nickname has been heard greeting
  shown(fresh: number): boolean; // a code whose number ends in these bits was shown a moment ago
  speed: Setting;
  density: Setting;
};
export type Range = { start: number; length: number };

type Binding = { alias: string; handle: number; at: number };
type Vote = { alias: string; word: number; at: number; used: boolean };
const AXES: Axis[] = ['speed', 'density'];
const DOWN: Record<number, Axis> = { [WORD.SLOWER]: 'speed', [WORD.LESS_DENSE]: 'density' };
const UP: Record<number, Axis> = { [WORD.FASTER]: 'speed', [WORD.MORE_DENSE]: 'density' };
const hex = (b: Uint8Array) => Array.from(b, v => v.toString(16).padStart(2, '0')).join('');

export class Adapt {
  private own: Own;
  private now: Record<Axis, number>; // the notch being sent
  private set: Record<Axis, number>;
  private lastStep: Record<Axis, number> = { speed: -Infinity, density: -Infinity };
  private lastDown: Record<Axis, number> = { speed: -Infinity, density: -Infinity };
  private binds = new Map<string, Binding>(); // by alias
  private votes: Vote[] = [];
  private done = new Map<string, number>(); // readers who said they have it all, and when
  private missedNow: Range[] = [];
  private replays: number[] = [];
  private replayed = new Set<string>(); // readers whose start has been acted on

  constructor(own: Own) {
    this.own = own;
    this.set = { speed: own.speed.set, density: own.density.set };
    this.now = { ...this.set };
  }

  level(axis: Axis): number { return this.now[axis]; }

  // The user moved a slider: that is what is asked for and what is sent, from now on.
  setUser(axis: Axis, notch: number) {
    const n = Math.max(this.own[axis].min, Math.round(notch));
    this.set[axis] = n;
    this.now[axis] = n;
  }

  private live(b: Binding, t: number) { return t - b.at <= BINDING_MS; }

  // The reader a one-byte handle names, if exactly one live reader's two-byte handle starts with it.
  private resolve(h: number, t: number): Binding | null {
    const found = [...this.binds.values()].filter(b => this.live(b, t) && b.handle >> 8 === h);
    return found.length === 1 ? found[0] : null;
  }

  // The nickname of the phone a one-byte handle names, if one live reader does.
  who(handle: number, t: number): Uint8Array | null {
    const b = this.resolve(handle, t);
    return b ? Uint8Array.from(b.alias.match(/../g) ?? [], h => parseInt(h, 16)) : null;
  }

  refusal = ''; // why the last frame was refused, for the log

  // What was heard, and when. Says whether it was taken in; a refused frame changes nothing.
  hear(f: Frame, t: number): boolean {
    this.refusal = '';
    if (f.kind === 'bind') {
      if (f.transfer.length !== this.own.transfer.length || !f.transfer.every((v, i) => v === this.own.transfer[i])) { this.refusal = 'another broadcast'; return false; }
      if (!this.own.greeted(f.alias)) { this.refusal = 'has not greeted'; return false; }
      if (!this.own.shown(f.fresh)) { this.refusal = 'no such code was shown'; return false; }
      const alias = hex(f.alias);
      this.binds.set(alias, { alias, handle: f.handle, at: t });
      if (!this.replayed.has(alias)) {
        this.replayed.add(alias);
        if (f.started > 0 && this.own.loop >= MIN_LOOP_S) this.replays.push(f.started);
      }
      return true;
    }
    const b = this.resolve(f.handle, t);
    if (!b) { this.refusal = 'it has not bound'; return false; }
    if (f.kind === 'missed') {
      if (f.length < 1 || f.start + f.length > this.own.pieces) { this.refusal = 'pieces out of range'; return false; }
      b.at = t;
      if (!this.missedNow.some(r => r.start === f.start && r.length === f.length) && this.missedNow.length < MAX_QUEUE) this.missedNow.push({ start: f.start, length: f.length });
      return true;
    }
    const w = f.word;
    if (w === WORD.STILL_HERE) { b.at = t; return true; }
    if (w === WORD.ALL_RECEIVED) { b.at = t; this.done.set(b.alias, t); return true; }
    if (!(w in DOWN) && !(w in UP)) { this.refusal = 'reserved word'; return false; } // reserved
    b.at = t;
    this.votes = this.votes.filter(v => !(v.alias === b.alias && (DOWN[v.word] ?? UP[v.word]) === (DOWN[w] ?? UP[w])));
    this.votes.push({ alias: b.alias, word: w, at: t, used: false });
    this.tick(t);
    return true;
  }

  // Applies what is waiting: a step down as soon as the time since the last one allows, a step up when nobody asks for down.
  tick(t: number) {
    this.votes = this.votes.filter(v => t - v.at <= VOTE_MS);
    for (const axis of AXES) {
      const min = this.own[axis].min;
      const asked = this.votes.filter(v => DOWN[v.word] === axis);
      const waiting = asked.filter(v => !v.used);
      if (waiting.length) {
        if (t - this.lastDown[axis] >= STEP_DOWN_MS && this.now[axis] > min) {
          this.now[axis]--;
          this.lastStep[axis] = this.lastDown[axis] = t;
          for (const v of waiting) v.used = true;
        } else if (this.now[axis] <= min) for (const v of waiting) v.used = true;
        continue;
      }
      if (asked.length) continue; // someone asked for down a moment ago: nothing goes up
      const up = this.votes.filter(v => UP[v.word] === axis && !v.used);
      if (up.length && this.now[axis] < this.set[axis] && t - this.lastStep[axis] >= STEP_UP_MS) {
        this.now[axis]++;
        this.lastStep[axis] = t;
        for (const v of up) v.used = true;
      }
    }
  }

  // The ranges of pieces to send first, oldest first; asking empties the list.
  takeMissed(): Range[] { const r = this.missedNow; this.missedNow = []; return r; }

  // The points to replay up to (0 to 255, a share of the loop), the latest joiner first; asking empties the list.
  takeReplay(): number[] { const r = this.replays.sort((a, b) => b - a); this.replays = []; return r; }

  // How many readers are bound now, and how many of them have said they have it all.
  readers(t: number): number { return [...this.binds.values()].filter(b => this.live(b, t)).length; }
  complete(t: number): number {
    let n = 0;
    for (const [alias, at] of this.done) { const b = this.binds.get(alias); if (b && this.live(b, t) && t - at <= BINDING_MS) n++; }
    return n;
  }
}
