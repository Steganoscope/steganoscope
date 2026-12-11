// Any sound the phone can read, written anew as mono AAC in ADTS at `kbps` kbit/s (32 unless asked for less), which the
// codes can carry faster than it plays, at `want` Hz, or at the rate of the source if that is 0. Its loudness is noted on
// the way, for the picture of it. With `seconds` above 0 only that much of the sound is made, for a sample of it, and `total`
// says how long the whole is. A sound the sound-file reader cannot open (a clip recorded on the phone is one) is read through
// the video framework instead, which opens everything the phone plays.
import AVFoundation

// The step that failed and the system's code are in the message, which is all the send log gets to see of it.
private func check(_ status: OSStatus, _ step: String) throws {
  if status != noErr { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status), userInfo: [NSLocalizedDescriptionKey: "This sound could not be read (\(step), status \(status))."]) }
}

private func pcm(_ rate: Double, _ channels: UInt32) -> AudioStreamBasicDescription {
  AudioStreamBasicDescription(mSampleRate: rate, mFormatID: kAudioFormatLinearPCM,
    mFormatFlags: kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked, mBytesPerPacket: 2 * channels,
    mFramesPerPacket: 1, mBytesPerFrame: 2 * channels, mChannelsPerFrame: channels, mBitsPerChannel: 16, mReserved: 0)
}

// A source of samples: `read` fills a buffer of whole frames at the rate and channels it was asked for and says how many it gave.
private typealias Read = (UnsafeMutablePointer<Int16>, Int) throws -> Int

func shrink(_ source: URL, _ target: URL, _ bars: Int, _ kbps: Int, _ want: Int, _ seconds: Int = 0) throws -> [String: Any] {
  var input: ExtAudioFileRef?
  let opened = ExtAudioFileOpenURL(source as CFURL, &input)
  if opened != noErr {
    if let clip = try? shrinkClip(source, target, bars, kbps, want, seconds) { return clip }
    try check(opened, "opening it")
  }
  defer { ExtAudioFileDispose(input!) }
  var found = AudioStreamBasicDescription()
  var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
  try check(ExtAudioFileGetProperty(input!, kExtAudioFileProperty_FileDataFormat, &size, &found), "reading its format")
  var frames: Int64 = 0
  var framesSize = UInt32(MemoryLayout<Int64>.size)
  try check(ExtAudioFileGetProperty(input!, kExtAudioFileProperty_FileLengthFrames, &framesSize, &frames), "reading its length")
  let whole = found.mSampleRate > 0 ? Double(frames) / found.mSampleRate : 0
  return try encode(target, bars, kbps, want, seconds, whole: whole, found: found.mSampleRate, channels: found.mChannelsPerFrame) { rate, channels in
    var read = pcm(rate, channels)
    try check(ExtAudioFileSetProperty(input!, kExtAudioFileProperty_ClientDataFormat, size, &read), "setting the format it is read as")
    return { buffer, room in
      var count = UInt32(room)
      var list = AudioBufferList(mNumberBuffers: 1,
        mBuffers: AudioBuffer(mNumberChannels: channels, mDataByteSize: UInt32(room) * 2 * channels, mData: buffer))
      try check(ExtAudioFileRead(input!, &count, &list), "reading its samples")
      return Int(count)
    }
  }
}

// The same through the video framework: the sound track of a clip (or of any sound it can play), as 16-bit samples.
func shrinkClip(_ source: URL, _ target: URL, _ bars: Int, _ kbps: Int, _ want: Int, _ seconds: Int = 0) throws -> [String: Any] {
  let asset = AVURLAsset(url: source)
  guard let track = asset.tracks(withMediaType: .audio).first else {
    throw NSError(domain: NSOSStatusErrorDomain, code: -1, userInfo: [NSLocalizedDescriptionKey: "There is no sound in this file."])
  }
  var found = 0.0, channels: UInt32 = 1
  if let described = (track.formatDescriptions.first).flatMap({ $0 as! CMFormatDescription }),
     let basic = CMAudioFormatDescriptionGetStreamBasicDescription(described)?.pointee {
    found = basic.mSampleRate
    channels = basic.mChannelsPerFrame
  }
  let whole = CMTimeGetSeconds(track.timeRange.duration)
  return try encode(target, bars, kbps, want, seconds, whole: whole.isFinite ? whole : 0, found: found, channels: channels) { rate, channels in
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
      AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: rate, AVNumberOfChannelsKey: Int(channels), AVLinearPCMBitDepthKey: 16,
      AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false])
    reader.add(output)
    if !reader.startReading() {
      throw NSError(domain: NSOSStatusErrorDomain, code: (reader.error as NSError?)?.code ?? -1,
        userInfo: [NSLocalizedDescriptionKey: "This sound could not be read (starting to read the clip's sound, \(reader.error?.localizedDescription ?? "no reason given"))."])
    }
    var pending: [Int16] = []
    return { buffer, room in
      let wanted = room * Int(channels)
      while pending.count < wanted, let next = output.copyNextSampleBuffer() {
        guard let block = CMSampleBufferGetDataBuffer(next) else { continue }
        let bytes = CMBlockBufferGetDataLength(block)
        var more = [Int16](repeating: 0, count: bytes / 2)
        more.withUnsafeMutableBytes { _ = CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: bytes / 2 * 2, destination: $0.baseAddress!) }
        pending += more
      }
      let given = min(wanted, pending.count) / Int(channels)
      for i in 0 ..< given * Int(channels) { buffer[i] = pending[i] }
      pending.removeFirst(given * Int(channels))
      if given == 0 && reader.status == .failed {
        throw NSError(domain: NSOSStatusErrorDomain, code: (reader.error as NSError?)?.code ?? -1,
          userInfo: [NSLocalizedDescriptionKey: "This sound could not be read (reading the clip's samples, \(reader.error?.localizedDescription ?? "no reason given"))."])
      }
      return given
    }
  }
}

// Writes `read`'s samples as mono AAC, noting their loudness. `open` is told the rate and channels the samples are wanted at.
private func encode(_ target: URL, _ bars: Int, _ kbps: Int, _ want: Int, _ seconds: Int, whole: Double, found: Double, channels found_channels: UInt32,
                    open: (Double, UInt32) throws -> Read) throws -> [String: Any] {
  let rate: Double = want > 0 ? Double(want) : [8000, 16000, 22050, 24000, 32000, 44100, 48000].contains(found) ? found : 44100
  let channels = min(2, max(1, found_channels))
  let read = try open(rate, channels)
  var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)

  var aac = AudioStreamBasicDescription()
  aac.mSampleRate = rate
  aac.mFormatID = kAudioFormatMPEG4AAC
  aac.mChannelsPerFrame = 1
  var output: ExtAudioFileRef?
  try check(ExtAudioFileCreateWithURL(target as CFURL, kAudioFileAAC_ADTSType, &aac, nil, AudioFileFlags.eraseFile.rawValue, &output), "making the file it is written to")
  defer { ExtAudioFileDispose(output!) }
  var written = pcm(rate, 1)
  try check(ExtAudioFileSetProperty(output!, kExtAudioFileProperty_ClientDataFormat, size, &written), "setting the format it is written from")
  var converter: AudioConverterRef?
  var pointer = UInt32(MemoryLayout<AudioConverterRef>.size)
  try check(ExtAudioFileGetProperty(output!, kExtAudioFileProperty_AudioConverter, &pointer, &converter), "reaching the encoder")
  var bitrate = UInt32(kbps * 1000)
  try check(AudioConverterSetProperty(converter!, kAudioConverterEncodeBitRate, 4, &bitrate), "setting the encoder rate")
  var config: UnsafeRawPointer? = nil
  try check(ExtAudioFileSetProperty(output!, kExtAudioFileProperty_ConverterConfig, UInt32(MemoryLayout<UnsafeRawPointer?>.size), &config), "refreshing the encoder")

  let room = 4096
  var samples = [Int16](repeating: 0, count: room * Int(channels))
  var mono = [Int16](repeating: 0, count: room)
  var loud: [Double] = [], sum = 0.0, counted = 0, total = 0
  let limit = seconds > 0 ? Int(rate) * seconds : Int.max
  while total < limit {
    let count = try samples.withUnsafeMutableBufferPointer { try read($0.baseAddress!, min(room, limit - total)) }
    if count == 0 { break }
    for i in 0 ..< count {
      var v = 0
      for c in 0 ..< Int(channels) { v += Int(samples[i * Int(channels) + c]) }
      mono[i] = Int16(v / Int(channels))
      sum += Double(mono[i]) * Double(mono[i])
      counted += 1
      if counted >= Int(rate / 10) {
        loud.append((sum / Double(counted)).squareRoot())
        sum = 0
        counted = 0
      }
    }
    total += count
    try mono.withUnsafeMutableBytes { raw in
      var list = AudioBufferList(mNumberBuffers: 1,
        mBuffers: AudioBuffer(mNumberChannels: 1, mDataByteSize: UInt32(count) * 2, mData: raw.baseAddress))
      try check(ExtAudioFileWrite(output!, UInt32(count), &list), "writing its samples")
    }
  }
  if total == 0 { throw NSError(domain: NSOSStatusErrorDomain, code: -1, userInfo: [NSLocalizedDescriptionKey: "There is no sound in this file."]) }
  if counted > 0 { loud.append((sum / Double(counted)).squareRoot()) }

  let peak = max(1, loud.max() ?? 1)
  let wave: [Int] = (0 ..< bars).map { bar in
    let from = bar * loud.count / bars
    let to = min(loud.count, max(from + 1, (bar + 1) * loud.count / bars))
    return from < to ? Int(loud[from ..< to].max()! / peak * 255) : 0
  }
  return ["sampleRate": Int(rate), "samples": total, "wave": wave, "total": whole]
}
