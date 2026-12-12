// The engine the app runs on: the native one (native/, C++). It is built into every release; without
// it the app does not start (_layout.tsx). Sealing and the keys stay in C++.
import { loadTransfer } from '@steganoscope/native';
import type { ChirpShape, TransferSigning } from '@steganoscope/native';
import { ULTRA_LEVEL, type Air, type Shape } from './air.ts';
import type { Signing } from './signing.ts';

// What was picked, shared, typed or recorded.
export type Content = { name: string; mime: string; bytes: Uint8Array };

// The same, ready to broadcast: cut into segments that are each of use on arrival (lib/prepare.ts).
// For a picture, width and height of the largest rung, `levels` how the rungs are cut (lib/ladder.ts) and `preview` the
// small picture that comes in the header; `order` names the segments, from 0, in the order of a loop, one named twice
// being sent twice (empty: each once). For sound, width is its length and height that of each segment, in
// milliseconds, and wave its loudness. A text has none of them: it is cut into pieces of about a code (lib/segments.ts).
export type Parcel = {
  name: string; mime: string; width: number; height: number; levels: string;
  wave: Uint8Array; preview: Uint8Array; segments: Uint8Array[]; order: number[];
};
export type Header = {
  name: string; mime: string; segments: number; width: number; height: number; levels: string;
  wave: Uint8Array; content: Uint8Array; // content: all of it when `segments` is 0, else the preview of a picture with levels
  // Who vouches for the transfer (lib/vouch.ts): the sender phone's key, the transfer's own key and the sender's signature over it. All empty for a transfer that is not signed.
  sender: Uint8Array; key: Uint8Array; certificate: Uint8Array;
};
export type Arrival = {
  status: 'seen' | 'progress' | 'opened' | 'failed';
  id: string; unit: number; header?: Header; data?: Uint8Array; error?: string;
};

// push() is called for every scanned string, and returns null for what is not of the broadcast being
// followed. forget() starts afresh.
export type StreamReceiver = { push(raw: string): Arrival | null; forget(): void };

// code() is the next QR code to show, as src/components/QrCode.tsx draws it, holding about `density`
// bytes. still() says whether that one code is all there is.
// setRepair() changes the spare sent, in per cent, from the next code on. prefer() sends these segments (from 0) next, each with new symbols,
// and then goes on where the loop was.
export type Sender = { still(density: number): boolean; code(density: number): Uint8Array; lastText(): string; setRepair(repair: number): void; prefer(segments: number[]): void };

// A signing for one transfer, made by the engine: give it to `sender` once the phone's key has vouched (lib/signing.ts).
export type EngineSigning = Signing & { native: TransferSigning };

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
  receiver(): StreamReceiver {
    const rx = need().createReceiver();
    return {
      push(raw) {
        const r = rx.push(raw, Date.now());
        if (r.status === 'ignored') return null;
        const h = r.header;
        return {
          status: r.status, id: r.id, unit: r.unit, error: r.error,
          header: h && {
            ...h, wave: new Uint8Array(h.wave), content: new Uint8Array(h.content),
            sender: new Uint8Array(h.sender), key: new Uint8Array(h.key), certificate: new Uint8Array(h.certificate),
          },
          data: r.data && new Uint8Array(r.data),
        };
      },
      forget: () => rx.forget(),
    };
  },
  // The greeting's modem (lib/air.ts): its sound is made and read in the native core, on another thread, so each answer is a promise. The app keys
  // are held there, the current one first.
  air(): Air {
    const t = need();
    const shape = (s: Shape): ChirpShape => ({ label: buffer(s.label), nonce: s.nonce, data: s.data });
    return {
      keys: t.hushKeys(),
      make: async (sh, data, minute, nonce, rate, tune) => new Uint8Array(await t.chirpMake(shape(sh), buffer(data), minute, buffer(nonce), 0, rate, tune?.drop ?? 0, tune?.level ?? ULTRA_LEVEL)),
      replay: async (sh, data, minute, nonce, key, rate, gain) => new Uint8Array(await t.chirpReplay(shape(sh), buffer(data), minute, buffer(nonce), key, rate, gain)),
      read: async (samples, rate, minutes, shapes, drops) =>
        (await t.chirpRead(buffer(samples), rate, minutes, shapes.map(shape), drops)).map(f => ({
          shape: f.shape, data: new Uint8Array(f.data), level: f.level, minute: f.minute, nonce: new Uint8Array(f.nonce), hush: f.hush, drop: f.drop,
        })),
    };
  },
  // The key of a transfer still to be made, which the phone's key vouches for (lib/signing.ts).
  signing(): EngineSigning {
    const native = need().createSigning();
    return { native, message: () => new Uint8Array(native.message()), vouch: (sender, certificate) => native.vouch(buffer(sender), buffer(certificate)) };
  },
  // `repair` is the spare sent, in per cent. With a `signing` that has been vouched for, the transfer is signed.
  sender(p: Parcel, repair: number, signing?: EngineSigning | null): Sender {
    const s = need().createSender(p.name, p.mime, p.width, p.height, p.levels, buffer(p.wave), buffer(p.preview), p.segments.map(buffer), p.order, repair, signing?.native);
    return { still: density => s.still(density), code: density => new Uint8Array(s.code(density)), lastText: () => s.lastText(), setRepair: r => s.setRepair(r), prefer: segments => s.prefer(segments) };
  },
};
