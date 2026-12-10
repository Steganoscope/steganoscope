// Turns pieces of ADTS sound into PCM at one rate, whatever rate a piece is at: the rungs of a sound are at different
// sample rates (8, 24 and 32 kHz), and a decoder set up for one rejects the frames of another. Each rate has a decoder of its own,
// which keeps its state from one piece to the next, and what it gives is brought to `SoundDecoder.rate`.
import AVFoundation

struct SoundError: LocalizedError {
  let errorDescription: String?
  init(_ text: String) { errorDescription = text }
}

private let rates: [Double] = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

final class SoundDecoder {
  static let rate = 44100.0

  private final class Stage {
    let decode: AVAudioConverter
    let resample: AVAudioConverter?
    init(decode: AVAudioConverter, resample: AVAudioConverter?) { self.decode = decode; self.resample = resample }
  }
  private var stages: [Double: Stage] = [:]
  private var channels: UInt32 = 0
  private(set) var format: AVAudioFormat?  // what comes out: set by the first piece

  // The AAC frames of a piece, without their headers.
  static func frames(_ data: [UInt8]) -> (frames: [Range<Int>], rate: Double, channels: UInt32) {
    var out: [Range<Int>] = [], p = 0, rate = 0.0, channels: UInt32 = 1
    while p + 7 <= data.count, data[p] == 0xff, data[p + 1] & 0xf0 == 0xf0 {
      let head = data[p + 1] & 1 == 1 ? 7 : 9
      let length = Int(data[p + 3] & 3) << 11 | Int(data[p + 4]) << 3 | Int(data[p + 5]) >> 5
      let index = Int(data[p + 2] >> 2 & 15)
      if length <= head || p + length > data.count || index >= rates.count { break }
      rate = rates[index]
      channels = UInt32(data[p + 2] & 1) << 2 | UInt32(data[p + 3] >> 6)
      out.append(p + head ..< p + length)
      p += length
    }
    return (out, rate, channels)
  }

  // The piece as PCM at `SoundDecoder.rate`; throws if it is not sound that can be played.
  func decode(_ piece: Data) throws -> AVAudioPCMBuffer? {
    let bytes = [UInt8](piece)
    let (list, rate, count) = SoundDecoder.frames(bytes)
    if list.isEmpty || count < 1 || count > 2 { throw SoundError("This piece is not sound that can be played.") }
    if format == nil {
      guard let made = AVAudioFormat(standardFormatWithSampleRate: SoundDecoder.rate, channels: count) else { throw SoundError("This sound cannot be played.") }
      format = made
      channels = count
    }
    guard let format, count == channels else { throw SoundError("This piece has other channels than the sound before it.") }

    let stage = try stage(rate, count, format)
    let longest = list.map(\.count).max()!
    let input = AVAudioCompressedBuffer(format: stage.decode.inputFormat, packetCapacity: AVAudioPacketCount(list.count), maximumPacketSize: longest)
    var at = 0
    for (i, frame) in list.enumerated() {
      bytes.withUnsafeBytes { raw in
        input.data.advanced(by: at).copyMemory(from: raw.baseAddress!.advanced(by: frame.lowerBound), byteCount: frame.count)
      }
      input.packetDescriptions![i] = AudioStreamPacketDescription(mStartOffset: Int64(at), mVariableFramesInPacket: 0, mDataByteSize: UInt32(frame.count))
      at += frame.count
    }
    input.packetCount = AVAudioPacketCount(list.count)
    input.byteLength = UInt32(at)

    guard let decoded = AVAudioPCMBuffer(pcmFormat: stage.decode.outputFormat, frameCapacity: AVAudioFrameCount(list.count * 1024 + 4096)) else { return nil }
    try run(stage.decode, into: decoded, from: input)
    guard let resample = stage.resample else { return decoded }
    let room = AVAudioFrameCount(Double(decoded.frameLength) * SoundDecoder.rate / rate) + 4096
    guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: room) else { return nil }
    try run(resample, into: out, from: decoded)
    return out
  }

  private func stage(_ rate: Double, _ channels: UInt32, _ format: AVAudioFormat) throws -> Stage {
    if let have = stages[rate] { return have }
    var description = AudioStreamBasicDescription(mSampleRate: rate, mFormatID: kAudioFormatMPEG4AAC, mFormatFlags: 0,
      mBytesPerPacket: 0, mFramesPerPacket: 1024, mBytesPerFrame: 0, mChannelsPerFrame: channels, mBitsPerChannel: 0, mReserved: 0)
    guard let aac = AVAudioFormat(streamDescription: &description),
          let pcm = AVAudioFormat(standardFormatWithSampleRate: rate, channels: channels),
          let decode = AVAudioConverter(from: aac, to: pcm) else { throw SoundError("This sound cannot be played.") }
    let resample = rate == SoundDecoder.rate ? nil : AVAudioConverter(from: pcm, to: format)
    if rate != SoundDecoder.rate && resample == nil { throw SoundError("This sound cannot be played.") }
    let made = Stage(decode: decode, resample: resample)
    stages[rate] = made
    return made
  }

  // One piece through a converter that keeps its state for the next: it is told there is no more for now, not that it is the end.
  private func run(_ converter: AVAudioConverter, into output: AVAudioPCMBuffer, from input: AVAudioBuffer) throws {
    var given = false, error: NSError?
    let status = converter.convert(to: output, error: &error) { _, status in
      if given {
        status.pointee = .noDataNow
        return nil
      }
      given = true
      status.pointee = .haveData
      return input
    }
    if let error { throw error }
    if status == .error { throw SoundError("This piece could not be decoded.") }
  }
}
