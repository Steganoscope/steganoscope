// Sound, for broadcasting and receiving it: the app's own small native module. Both sides speak AAC
// in ADTS frames, which can be cut between any two frames into pieces that play one after another.
import { requireNativeModule } from 'expo';

export type Shrunk = { sampleRate: number; samples: number; wave: number[] };
export type Playing = {
  tag: number;   // the piece being heard, or -1 when nothing is
  ms: number;    // how far into it
  ahead: number; // pieces waiting after it
};

type Audio = {
  // Reads any sound the phone can play and writes it to `target` as mono AAC at `kbps` kbit/s, at `rate` Hz (0: the
  // source's own). `wave` is its loudness from start to end, in `bars` values from 0 to 255. Android always writes 32
  // kbit/s at the source's rate.
  shrink(source: string, target: string, bars: number, kbps: number, rate: number): Promise<Shrunk>;
  // Queues a piece; it follows what is queued without a gap. `tag` names it in status().
  play(piece: Uint8Array, tag: number): void;
  status(): Playing;
  setMuted(muted: boolean): void;
  setPaused(paused: boolean): void;
  stop(): void;
};

export default requireNativeModule<Audio>('SteganoscopeAudio');
