// What the camera screen shows: it feeds scanned strings to the engine and collects the segments of
// the broadcast being received. Nothing is saved. No React Native imports, so it is tested in Node
// (test/receive.test.ts).
import type { Arrival, Header, StreamReceiver } from './engine.ts';
import { rungsOf } from './soundrungs.ts';

export type Item = {
  id: string;
  header: Header;
  parts: (Uint8Array | undefined)[]; // one for each segment, in order
  got: number;                       // how many of them are here
  first: number;                     // the segment that came first: where someone joining late came in
  latest: number;                    // the segment that came last: where the sender is
  low?: number;                      // of sound in rungs, the first segment of the lowest rung to come: where it is sweeping when joined
};
export type Shown = { kind: 'waiting' } | { kind: 'content'; item: Item } | { kind: 'error'; message: string };

export const complete = (item: Item) => item.got === item.parts.length;

export class Reception {
  shown: Shown = { kind: 'waiting' };
  changed: (shown: Shown) => void = () => {};
  seenAt = 0; // when a code of this broadcast was last scanned
  private rx: StreamReceiver;
  private id = '';
  private early = new Map<number, Uint8Array>(); // segments that came before the header
  private dropped: Shown | null = null;           // what dismiss() threw away, until something else is shown or drop()
  private restored = false;                       // brought back by undo(): the engine has forgotten it and will open it again

  constructor(rx: StreamReceiver) {
    this.rx = rx;
  }

  // Call for every string the camera reports. Returns what the engine made of it, or null for
  // anything that is not a code of a broadcast still wanted.
  scan(raw: string, now = Date.now()): Arrival | null {
    const r = this.rx.push(raw);
    if (!r) return null;
    if (r.id !== this.id) this.start(r.id);
    this.seenAt = now;
    if (r.status === 'failed') this.set({ kind: 'error', message: r.error ?? 'damaged' });
    else if (r.status === 'opened') this.take(r);
    return r;
  }

  // Throws away what arrived. A broadcast still in view is received again from the start. What was thrown away can be brought
  // back by undo() until something else is shown or drop() is called.
  dismiss() {
    const was = this.shown.kind === 'content' ? this.shown : null;
    this.start('');
    this.rx.forget();
    this.set({ kind: 'waiting' });
    this.dropped = was;
  }

  get canUndo() { return this.dropped !== null && this.shown.kind === 'waiting'; }

  // Brings back what dismiss() threw away, with what had arrived. The same broadcast, still in view, goes on from there.
  undo(): boolean {
    const back = this.dropped;
    if (!back || back.kind !== 'content' || this.shown.kind !== 'waiting') return false;
    this.dropped = null;
    this.id = back.item.id;
    this.restored = true;
    this.set(back);
    return true;
  }

  // The time to undo is up.
  drop() { this.dropped = null; }

  private start(id: string) {
    this.id = id;
    this.restored = false;
    this.early.clear();
  }

  private take(r: Arrival) {
    const shown = this.shown.kind === 'content' && this.shown.item.id === this.id ? this.shown.item : null;
    if (r.header && this.restored && shown) { this.restored = false; return; } // opened again after undo(): it goes on as it was
    if (r.header) {
      const h = r.header, parts = new Array<Uint8Array | undefined>(h.segments || 1).fill(undefined);
      const item: Item = { id: this.id, header: h, parts, got: 0, first: 0, latest: 0 };
      if (h.segments === 0) this.add(item, 0, h.content);
      else for (const [unit, data] of this.early) this.add(item, unit - 1, data);
      this.early.clear();
      this.set({ kind: 'content', item });
    } else if (r.data) {
      if (!shown) { this.early.set(r.unit, r.data); return; }
      // A copy, so that the screen sees that something changed.
      const item = { ...shown, parts: shown.parts.slice() };
      this.add(item, r.unit - 1, r.data);
      this.set({ kind: 'content', item });
    }
  }

  private add(item: Item, index: number, data: Uint8Array) {
    if (index < 0 || index >= item.parts.length || item.parts[index]) return;
    item.parts[index] = data;
    if (item.got === 0) item.first = index;
    if (item.low === undefined) { const r = rungsOf(item.header.levels, item.parts.length); if (r && index < r.count) item.low = index; }
    item.latest = index;
    item.got++;
  }

  private set(next: Shown) {
    if (next.kind === 'content' && next !== this.dropped) this.dropped = null;
    this.shown = next;
    this.changed(next);
  }
}
