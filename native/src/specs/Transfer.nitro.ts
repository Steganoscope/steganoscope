// The native core (core/) as seen from JavaScript: content goes in on one side and comes out on the
// other. Sealing and the keys stay in C++. `npm run codegen` turns this into the C++ interfaces that
// cpp/ implements.
import type { HybridObject } from 'react-native-nitro-modules'

type Native = { ios: 'c++'; android: 'c++' }

export type ArrivalStatus = 'ignored' | 'seen' | 'progress' | 'opened' | 'failed'

// What is being broadcast (core/containers.hpp, Header). `content` holds it when it is short enough
// to come with the header; `segments` is then 0.
export interface ContentHeader {
  name: string
  mime: string
  segments: number
  width: number
  height: number
  strip: number
  wave: ArrayBuffer
  content: ArrayBuffer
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
  // Changes the spare sent, in per cent of each unit, from the next code on.
  setRepair(repair: number): void
}

export interface Transfer extends HybridObject<Native> {
  // The largest broadcast, in bytes of content.
  readonly maxLen: number
  createReceiver(): TransferReceiver
  // Seals the content with the current app key. `repair` is the spare sent, in per cent of each unit: a quarter in its own turn, the rest in the next group's.
  createSender(name: string, mime: string, width: number, height: number, strip: number, wave: ArrayBuffer, segments: ArrayBuffer[], repair: number): TransferSender
}
