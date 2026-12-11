// Sound, for broadcasting and receiving it: the app's own small native module. Both sides speak AAC
// in ADTS frames, which can be cut between any two frames into pieces that play one after another.
import { requireNativeModule } from 'expo';

// `total` is how long the whole source is in seconds, whether or not all of it was made (where the module says: not on Android).
export type Shrunk = { sampleRate: number; samples: number; wave: number[]; total?: number };
export type Playing = {
  tag: number;   // the piece being heard, or -1 when nothing is
  ms: number;    // how far into it
  ahead: number; // pieces waiting after it
};

type Audio = {
  // Reads any sound the phone can play and writes it to `target` as mono AAC at `kbps` kbit/s, at `rate` Hz (0: the
  // source's own). `wave` is its loudness from start to end, in `bars` values from 0 to 255. Android always writes 32
  // kbit/s at the source's rate. With `seconds` only that much of the sound is made, for a sample of it (iOS only).
  shrink(source: string, target: string, bars: number, kbps: number, rate: number, seconds?: number): Promise<Shrunk>;
  // Queues a piece; it follows what is queued without a gap. `tag` names it in status().
  play(piece: Uint8Array, tag: number): void;
  status(): Playing;
  setMuted(muted: boolean): void;
  setPaused(paused: boolean): void;
  stop(): void;
  // How the phone's sound is set up (category, mode, rate, volume, route), as one line of text for the notes of a build made for measuring;
  // missing on Android.
  sessionInfo?(): string;
  // The greeting (src/lib/chirp.ts, src/lib/hello.ts): samples out and samples in. Where a build has no such sound
  // (Android, for now) these are missing, and there is no greeting.
  // The rate the speaker runs at, in Hz.
  greetRate?(): number;
  // Plays 16-bit little-endian mono samples at `rate` Hz, at most twenty seconds of them.
  greetPlay?(pcm: Uint8Array, rate: number): void;
  // Plays 16-bit little-endian mono samples that are meant to be heard (the replay of a chirp, lowered into the range of hearing), at
  // most ten seconds of them, as a system sound: it follows the silent switch and the ringer's volume.
  greetPlayAudible?(pcm: Uint8Array, rate: number): void;
  // Starts keeping the last sixteen seconds the microphone hears, without the phone's voice processing; throws when the
  // microphone may not be used.
  greetListen?(): void;
  // What was kept, as 16-bit little-endian mono samples, and the rate it was recorded at.
  greetHeard?(): { rate: number; samples: Uint8Array };
  // Stops listening and playing, and lets go of the sound.
  greetStop?(): void;
};

export default requireNativeModule<Audio>('SteganoscopeAudio');
