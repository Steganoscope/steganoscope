// What the camera screen shows: it feeds scanned strings to the engine and collects the segments of
// the broadcast being received. Nothing is saved. No React Native imports, so it is tested in Node
// (test/receive.test.ts).
import type { Arrival, Header, StreamReceiver } from './engine.ts';

export type Item = {
  id: string;
  header: Header;
  parts: (Uint8Array | undefined)[]; // one for each segment, in order
  got: number;                       // how many of them are here
  first: number;                     // the segment that came first: where someone joining late came in
  latest: number;                    // the segment that came last: where the sender is
};
export type Shown = { kind: 'waiting' } | { kind: 'content'; item: Item } | { kind: 'error'; message: string };

export const complete = (item: Item) => item.got === item.parts.length;

// A dismissed broadcast is left alone for as long as it stays in view, and this long after.
const AGAIN_AFTER_MS = 3000;

export class Reception {
  shown: Shown = { kind: 'waiting' };
  changed: (shown: Shown) => void = () => {};
  seenAt = 0; // when a code of this broadcast was last scanned
  private rx: StreamReceiver;
  private id = '';
  private early = new Map<number, Uint8Array>(); // segments that came before the header
  private dismissed: { id: string; at: number } | null = null;

  constructor(rx: StreamReceiver) {
    this.rx = rx;
  }

  // Call for every string the camera reports. Returns what the engine made of it, or null for
  // anything that is not a code of a broadcast still wanted.
  scan(raw: string, now = Date.now()): Arrival | null {
    const r = this.rx.push(raw);
    if (!r) return null;
    if (this.dismissed && r.id === this.dismissed.id) {
      if (now - this.dismissed.at < AGAIN_AFTER_MS) this.dismissed.at = now;
      else { this.dismissed = null; this.start(''); this.rx.forget(); }
      return null;
    }
    if (r.id !== this.id) this.start(r.id);
    this.seenAt = now;
    if (r.status === 'failed') this.set({ kind: 'error', message: r.error ?? 'damaged' });
    else if (r.status === 'opened') this.take(r);
    return r;
  }

  // Throws away what arrived.
  dismiss(now = Date.now()) {
    if (this.id) this.dismissed = { id: this.id, at: now };
    this.set({ kind: 'waiting' });
  }

  private start(id: string) {
    this.id = id;
    this.early.clear();
  }

  private take(r: Arrival) {
    const shown = this.shown.kind === 'content' && this.shown.item.id === this.id ? this.shown.item : null;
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
    item.latest = index;
    item.got++;
  }

  private set(next: Shown) {
    this.shown = next;
    this.changed(next);
  }
}
