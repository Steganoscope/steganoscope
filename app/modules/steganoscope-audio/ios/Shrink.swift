// Any sound the phone can read, written anew as mono AAC in ADTS at `kbps` kbit/s (32 unless asked for less), which the
// codes can carry faster than it plays, at `want` Hz, or at the rate of the source if that is 0. Its loudness is noted on
// the way, for the picture of it. With `seconds` above 0 only that much of the sound is made, for a sample of it, and `total`
// says how long the whole is.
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

func shrink(_ source: URL, _ target: URL, _ bars: Int, _ kbps: Int, _ want: Int, _ seconds: Int = 0) throws -> [String: Any] {
  var input: ExtAudioFileRef?
  try check(ExtAudioFileOpenURL(source as CFURL, &input), "opening it")
  defer { ExtAudioFileDispose(input!) }
  var found = AudioStreamBasicDescription()
  var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
  try check(ExtAudioFileGetProperty(input!, kExtAudioFileProperty_FileDataFormat, &size, &found), "reading its format")
  var frames: Int64 = 0
  var framesSize = UInt32(MemoryLayout<Int64>.size)
  try check(ExtAudioFileGetProperty(input!, kExtAudioFileProperty_FileLengthFrames, &framesSize, &frames), "reading its length")
  let whole = found.mSampleRate > 0 ? Double(frames) / found.mSampleRate : 0

  let rate: Double = want > 0 ? Double(want) : [8000, 16000, 22050, 24000, 32000, 44100, 48000].contains(found.mSampleRate) ? found.mSampleRate : 44100
  let channels = min(2, max(1, found.mChannelsPerFrame))
  var read = pcm(rate, channels)
  try check(ExtAudioFileSetProperty(input!, kExtAudioFileProperty_ClientDataFormat, size, &read), "setting the format it is read as")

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
    var count = UInt32(min(room, limit - total))
    try samples.withUnsafeMutableBytes { raw in
      var list = AudioBufferList(mNumberBuffers: 1,
        mBuffers: AudioBuffer(mNumberChannels: channels, mDataByteSize: UInt32(raw.count), mData: raw.baseAddress))
      try check(ExtAudioFileRead(input!, &count, &list), "reading its samples")
    }
    if count == 0 { break }
    for i in 0 ..< Int(count) {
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
    total += Int(count)
    try mono.withUnsafeMutableBytes { raw in
      var list = AudioBufferList(mNumberBuffers: 1,
        mBuffers: AudioBuffer(mNumberChannels: 1, mDataByteSize: count * 2, mData: raw.baseAddress))
      try check(ExtAudioFileWrite(output!, count, &list), "writing its samples")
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
