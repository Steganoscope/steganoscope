// The native core (core/) as seen from JavaScript: a file goes in on one side and comes out on the
// other. Containers, sealing and the keys stay in C++. `npm run codegen` turns this into the C++
// interfaces that cpp/ implements.
import type { HybridObject } from 'react-native-nitro-modules'

type Native = { ios: 'c++'; android: 'c++' }

export type PushStatus = 'ignored' | 'progress' | 'ready' | 'corrupt'

// What one scanned string did: 'ready' means the stream is complete; call finish() to reassemble it.
export interface Pushed {
  status: PushStatus
  id: string
  n: number
  len: number
  rank: number
}

export interface ReceivedFile {
  name: string
  mime: string
  bytes: ArrayBuffer
}

export interface Assembled {
  id: string
  file?: ReceivedFile
  error?: string
}

export interface TransferReceiver extends HybridObject<Native> {
  push(frame: string, now: number): Pushed
  // Reassembles and opens a stream reported ready, on a background thread.
  finish(id: string): Promise<Assembled>
  hold(id: string, until: number): void
}

export interface TransferEncoder extends HybridObject<Native> {
  readonly id: string
  readonly n: number
  readonly b: number
  readonly len: number
  // The QR code of symbol `seed`: one byte per module including the quiet zone, 0 for dark and
  // 255 for light, row by row; the code is a square.
  code(seed: number): ArrayBuffer
}

export interface Transfer extends HybridObject<Native> {
  // The largest broadcast, in bytes: the file with its name and type, and the sealing.
  readonly maxLen: number
  createReceiver(maxStreams: number): TransferReceiver
  // Packs a file and seals it with the current app key. Blocks of `block` bytes, or larger where
  // there would otherwise be too many of them. Throws when the file is too large.
  createEncoder(content: ArrayBuffer, name: string, mime: string, block: number): TransferEncoder
}
