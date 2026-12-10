// Plays pieces of ADTS sound as they are queued, through one decoder, so that one follows another
// without a gap.
import AVFoundation

private let rates: [Double] = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

final class Player {
  private struct Piece {
    let id: Int
    let tag: Int
    let seconds: Double
  }
  private let engine = AVAudioEngine()
  private let node = AVAudioPlayerNode()
  private var converter: AVAudioConverter?
  private var pieces: [Piece] = [] // queued and not yet heard to the end
  private var next = 0
  private var since = Date()       // when the first of them began
  private var pausedAt: Date?
  private let lock = NSLock()

  init() throws {
    try AVAudioSession.sharedInstance().setCategory(.playback)
    try AVAudioSession.sharedInstance().setActive(true)
    engine.attach(node)
  }

  // The AAC frames of a piece, without their headers.
  private func frames(_ data: [UInt8]) -> (frames: [Range<Int>], rate: Double, channels: UInt32) {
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

  func play(_ piece: Data, _ tag: Int) throws {
    let bytes = [UInt8](piece)
    let (list, rate, channels) = frames(bytes)
    if list.isEmpty || channels < 1 || channels > 2 { return }

    if converter == nil {
      var description = AudioStreamBasicDescription(mSampleRate: rate, mFormatID: kAudioFormatMPEG4AAC, mFormatFlags: 0,
        mBytesPerPacket: 0, mFramesPerPacket: 1024, mBytesPerFrame: 0, mChannelsPerFrame: channels, mBitsPerChannel: 0, mReserved: 0)
      guard let aac = AVAudioFormat(streamDescription: &description),
            let pcm = AVAudioFormat(standardFormatWithSampleRate: rate, channels: channels),
            let made = AVAudioConverter(from: aac, to: pcm) else { return }
      converter = made
      engine.connect(node, to: engine.mainMixerNode, format: pcm)
      try engine.start()
      if pausedAt == nil { node.play() }
    }
    guard let converter else { return }

    let longest = list.map(\.count).max()!
    let input = AVAudioCompressedBuffer(format: converter.inputFormat, packetCapacity: AVAudioPacketCount(list.count), maximumPacketSize: longest)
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

    guard let output = AVAudioPCMBuffer(pcmFormat: converter.outputFormat, frameCapacity: AVAudioFrameCount(list.count * 1024 + 4096)) else { return }
    var given = false, error: NSError?
    converter.convert(to: output, error: &error) { _, status in
      if given {
        status.pointee = .noDataNow // not the end: the decoder keeps its state for the next piece
        return nil
      }
      given = true
      status.pointee = .haveData
      return input
    }
    if let error { throw error }

    lock.lock()
    next += 1
    let id = next
    if pieces.isEmpty { since = Date() }
    pieces.append(Piece(id: id, tag: tag, seconds: Double(output.frameLength) / rate))
    lock.unlock()
    node.scheduleBuffer(output, completionCallbackType: .dataPlayedBack) { [weak self] _ in self?.finished(id) }
  }

  private func finished(_ id: Int) {
    lock.lock()
    pieces.removeAll { $0.id <= id }
    since = Date()
    lock.unlock()
  }

  func status() -> [String: Int] {
    lock.lock()
    defer { lock.unlock() }
    guard let first = pieces.first else { return ["tag": -1, "ms": 0, "ahead": 0] }
    let heard = min(first.seconds, max(0, (pausedAt ?? Date()).timeIntervalSince(since)))
    return ["tag": first.tag, "ms": Int(heard * 1000), "ahead": pieces.count - 1]
  }

  func setMuted(_ muted: Bool) { node.volume = muted ? 0 : 1 }

  func setPaused(_ paused: Bool) {
    lock.lock()
    defer { lock.unlock() }
    if paused, pausedAt == nil {
      pausedAt = Date()
      node.pause()
    } else if !paused, let at = pausedAt {
      since = since.addingTimeInterval(Date().timeIntervalSince(at))
      pausedAt = nil
      if engine.isRunning { node.play() }
    }
  }

  func close() {
    node.stop()
    engine.stop()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}
