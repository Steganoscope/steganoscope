// What the camera screen shows: it feeds scanned strings to the engine and holds the transfer in
// progress, or what arrived. Nothing is saved. No React Native imports, so it is tested in Node
// (test/receive.test.ts).
import type { Content, Progress, Scanned, StreamReceiver } from './engine.ts';

export type Shown =
  | { kind: 'waiting' }
  | { kind: 'progress'; progress: Progress }
  | { kind: 'received'; id: string; file: Content }
  | { kind: 'error'; message: string };

export class Reception {
  shown: Shown = { kind: 'waiting' };
  changed: (shown: Shown) => void = () => {};
  private rx: StreamReceiver;
  private assembling = false;

  constructor(rx: StreamReceiver) {
    this.rx = rx;
  }

  // Call for every string the camera reports. Returns what the engine made of it, or null for
  // anything that is not a frame of a stream still wanted.
  scan(raw: string): Scanned | null {
    if (this.assembling) return null;
    const r = this.rx.push(raw);
    if (!r) return null;
    if (r.error) this.show({ kind: 'error', message: r.error });
    else this.show({ kind: 'progress', progress: r });
    if (r.ready) this.assemble(r.id);
    return r;
  }

  // Throws away what arrived. The same broadcast can be received again after a moment.
  dismiss() {
    if (this.shown.kind === 'received') this.rx.hold(this.shown.id, 3000);
    this.set({ kind: 'waiting' });
  }

  private async assemble(id: string) {
    this.assembling = true;
    const { file, error } = await this.rx.finish(id).catch((e: Error) => ({ file: undefined, error: e.message }));
    this.assembling = false;
    this.show(file ? { kind: 'received', id, file } : { kind: 'error', message: error ?? 'corrupt stream' });
  }

  // Replacing what arrived with something else lets it be received again at once.
  private show(next: Shown) {
    if (this.shown.kind === 'received') this.rx.hold(this.shown.id, 0);
    this.set(next);
  }

  private set(next: Shown) {
    this.shown = next;
    this.changed(next);
  }
}
