// The engine the app runs on: the native one (native/, C++). It is built into every release; without
// it the app does not start (_layout.tsx). A file goes in on one side and comes out on the other:
// containers, sealing and the keys stay in C++.
import { loadTransfer } from '@steganoscope/native';

export type Content = { name: string; mime: string; bytes: Uint8Array };
export type Progress = { id: string; n: number; len: number; rank: number };
export type Scanned = Progress & { ready?: boolean; error?: string };

// push() is called for every scanned string; finish() reassembles and opens a stream reported ready,
// off the JavaScript thread; hold() ignores a stream for the next `ms` milliseconds.
export type StreamReceiver = {
  push(raw: string): Scanned | null;
  finish(id: string): Promise<{ file?: Content; error?: string }>;
  hold(id: string, ms: number): void;
};

// code() is the QR code of one symbol, as src/components/QrCode.tsx draws it.
export type Encoder = { n: number; len: number; code(seed: number): Uint8Array };

const transfer = loadTransfer();

// Why the app cannot run, or null.
export const engineError = transfer ? null : 'This build of Steganoscope lacks its transfer engine. Install a release build.';

function need() {
  if (!transfer) throw new Error(engineError!);
  return transfer;
}

// An ArrayBuffer holding exactly these bytes.
const buffer = (b: Uint8Array) =>
  (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b.buffer : b.slice().buffer) as ArrayBuffer;

export const engine = {
  get maxLen() { return need().maxLen; },
  receiver(): StreamReceiver {
    const rx = need().createReceiver(8);
    return {
      push(raw) {
        const r = rx.push(raw, Date.now());
        if (r.status === 'ignored') return null;
        const progress = { id: r.id, n: r.n, len: r.len, rank: r.rank };
        if (r.status === 'ready') return { ...progress, ready: true };
        if (r.status === 'corrupt') return { ...progress, error: 'corrupt stream' };
        return progress;
      },
      async finish(id) {
        const { file, error } = await rx.finish(id);
        return file ? { file: { name: file.name, mime: file.mime, bytes: new Uint8Array(file.bytes) } } : { error: error ?? 'corrupt stream' };
      },
      hold: (id, ms) => rx.hold(id, Date.now() + ms),
    };
  },
  encoder({ name, mime, bytes }: Content, block: number): Encoder {
    const e = need().createEncoder(buffer(bytes), name, mime, block);
    return { n: e.n, len: e.len, code: seed => new Uint8Array(e.code(seed)) };
  },
};
