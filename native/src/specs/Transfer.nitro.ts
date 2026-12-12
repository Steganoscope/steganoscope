// The native core (core/) as seen from JavaScript: content goes in on one side and comes out on the
// other. Sealing and the keys stay in C++. `npm run codegen` turns this into the C++ interfaces that
// cpp/ implements.
import type { HybridObject } from 'react-native-nitro-modules'

type Native = { ios: 'c++'; android: 'c++' }

export type ArrivalStatus = 'ignored' | 'seen' | 'progress' | 'opened' | 'failed'

// What is being broadcast (core/containers.hpp, Header). `content` holds it when it is short enough
// to come with the header, and `segments` is then 0; with `levels` it is a preview instead.
export interface ContentHeader {
  name: string
  mime: string
  segments: number
  width: number
  height: number
  levels: string
  wave: ArrayBuffer
  content: ArrayBuffer
  // Who vouches for the transfer: the key of the sender's phone, the transfer's own key, and the sender's signature
  // over the transfer and that key. All empty for a transfer that is not signed. The core checks the units against
  // `key`; whether `sender` signed `key` is for the platform to check (app/src/lib/vouch.ts).
  sender: ArrayBuffer
  key: ArrayBuffer
  certificate: ArrayBuffer
}

// What one scanned string did: 'opened' brings the header (unit 0) or the data of one segment.
export interface Arrival {
  status: ArrivalStatus
  id: string
  unit: number
  header?: ContentHeader
  data?: ArrayBuffer
  error?: string
}

export interface TransferReceiver extends HybridObject<Native> {
  push(code: string, now: number): Arrival
  // Starts afresh: the broadcast being followed is received again from nothing.
  forget(): void
}

export interface TransferSender extends HybridObject<Native> {
  // Whether everything fits in one code of `density` bytes, which is then all there is to show.
  still(density: number): boolean
  // The next QR code to show: one byte per module including the quiet zone, 0 for dark and 255 for
  // light, row by row; the code is a square.
  code(density: number): ArrayBuffer
  // The text of the code `code` made last (protocol / transfer / unit / length / number / symbols), which is what a reading phone's camera reports
  // for it; empty before the first.
  lastText(): string
  // Changes the spare sent, in per cent of each unit, from the next code on.
  setRepair(repair: number): void
  // Sends these segments (from 0) next, in this order, each with enough new symbols to open from nothing, and then goes on where the loop
  // was: what a reading phone said it missed, or the start of the loop for one that joined late. A number that is not a segment is left out.
  prefer(segments: number[]): void
}

// The signing of one transfer: its own key, made afresh, and the identity it will have. The phone's key signs
// `message()`, which names the transfer and its key, and `vouch` gives the core that signature.
export interface TransferSigning extends HybridObject<Native> {
  message(): ArrayBuffer
  // `sender` is the phone's public key (33 bytes, compressed) and `certificate` its 64-byte signature of `message()`.
  vouch(sender: ArrayBuffer, certificate: ArrayBuffer): void
}

// A kind of frame on the air (core/chirp.hpp, Shape): its label, the bytes of its plain nonce and of its data.
export interface ChirpShape {
  label: ArrayBuffer
  nonce: number
  data: number
}

// A frame as it was heard (core/chirp.hpp, Found): which shape (its place in the list given), its data, how loud it came in (0 to 60 dB), what it was
// sent with, which app key read it (0 is the current one) and the band it was read in (0 is the plain one).
export interface ChirpFound {
  shape: number
  data: ArrayBuffer
  level: number
  minute: number
  nonce: ArrayBuffer
  hush: number
  drop: number
}

export interface Transfer extends HybridObject<Native> {
  createReceiver(): TransferReceiver
  createSigning(): TransferSigning
  // The keyed stream of the ultrasound greeting (docs/protocol.md, Greeting) under app key number `key` (0 is the current
  // one, as many as `hushKeys()`): `n` bytes (at most 2048) that depend on the key, the minute and a nonce of at most 16 bytes.
  hushKeys(): number
  hush(key: number, minute: number, nonce: ArrayBuffer, n: number): ArrayBuffer
  // The greeting as sound (core/chirp.hpp, docs/protocol.md Greeting), made and read off the thread that draws the screen. Sound goes in and
  // out as 16-bit little-endian mono samples, as the audio module takes and gives it. `key` is the app key (0 is the current one).
  // `chirpMake`: the frame, sent `drop` Hz lower than the plain band at a peak of `level` (0 to 1). `chirpReplay`: the same frame lowered by 16 kHz, to be
  // heard, at most `gain` of the full scale. `chirpRead`: the frames in `samples` (only the last 40 seconds are read), as sent in one of `minutes`, of
  // one of `shapes`, in each of the bands `drops`. A rate that cannot carry the band, or sizes out of bounds, reject.
  chirpMake(shape: ChirpShape, data: ArrayBuffer, minute: number, nonce: ArrayBuffer, key: number, rate: number, drop: number, level: number): Promise<ArrayBuffer>
  chirpReplay(shape: ChirpShape, data: ArrayBuffer, minute: number, nonce: ArrayBuffer, key: number, rate: number, gain: number): Promise<ArrayBuffer>
  chirpRead(samples: ArrayBuffer, rate: number, minutes: number[], shapes: ChirpShape[], drops: number[]): Promise<ChirpFound[]>
  // Seals the content with the current app key. `repair` is the spare sent, in per cent of each unit: a quarter in its own turn, the rest in the next group's.
  // With `signing`, vouched for, every unit is signed and the header names the phone's key; the transfer then has the signing's identity. Without it nothing is signed.
  // `levels` is how a picture's rungs are cut, and `preview` the small picture that travels in the header with it (both empty for what has none). `order` names the segments, from 0, in the order of a loop, a segment named twice being sent twice; empty: each once, in turn.
  createSender(name: string, mime: string, width: number, height: number, levels: string, wave: ArrayBuffer, preview: ArrayBuffer, segments: ArrayBuffer[], order: number[], repair: number, signing: TransferSigning | undefined): TransferSender
}
