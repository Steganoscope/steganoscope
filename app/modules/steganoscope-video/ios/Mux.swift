// A received clip kept as a file: the H.264 groups and the AAC pieces that came with them are written as an .mp4 exactly as
// they are (nothing is encoded or decoded again). Everything that comes in is checked, in sizes and in form, before anything
// is made of it, and what is not as it should be is refused with an error, never trapped on.
// This file needs only VideoCodec.swift (VideoError, isAVCC and the bounds), so it is tested on its own (see docs/development.md).
import AVFoundation
import CoreMedia

// Bounds, in addition to those of VideoCodec.swift.
let maxMuxGroups = 64
let maxAudioPieceBytes = 60000
let maxAudioPieceSeconds = 4.0     // the sound of one piece; a piece is meant to be about one group long
let maxMuxBytes = 32 * 1024 * 1024  // all video and sound together

// The samples at the start of a stream of AAC the encoder spends getting going, which a player does not play: the sound
// is put that much early, so that what is meant for second 0 is heard at second 0.
private let aacStartUp = 2112

// The sample rates an ADTS header can name (index 0 to 12).
private let adtsRates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

private struct AdtsFormat: Equatable {
  var rateIndex: Int
  var channels: Int
  var rate: Int { adtsRates[rateIndex] }
}

// The AAC frames of one piece of sound in ADTS: where the bytes of each are (counted from the start of `piece`, behind the
// header of the frame), and the one format they share. Nil for what is not whole ADTS frames of AAC-LC, mono or stereo,
// one block of data each, with nothing left over.
private func adtsFrames(_ piece: Data) -> (ranges: [Range<Int>], format: AdtsFormat)? {
  let n = piece.count
  guard n > 0, n <= maxAudioPieceBytes else { return nil }
  let s = piece.startIndex
  var at = 0
  var ranges: [Range<Int>] = []
  var format: AdtsFormat?
  while at < n {
    guard at + 7 <= n else { return nil }
    let b0 = piece[s + at], b1 = piece[s + at + 1], b2 = piece[s + at + 2], b3 = piece[s + at + 3]
    let b4 = piece[s + at + 4], b5 = piece[s + at + 5], b6 = piece[s + at + 6]
    guard b0 == 0xFF, b1 & 0xF6 == 0xF0 else { return nil }          // sync word, MPEG-4, layer 0
    let header = b1 & 1 == 1 ? 7 : 9                                  // nine with the check value
    guard b2 >> 6 == 1 else { return nil }                            // AAC-LC
    let rateIndex = Int((b2 >> 2) & 0xF)
    let channels = Int(((b2 & 1) << 2) | (b3 >> 6))
    guard rateIndex < adtsRates.count, channels == 1 || channels == 2 else { return nil }
    let length = (Int(b3 & 3) << 11) | (Int(b4) << 3) | Int(b5 >> 5)
    guard b6 & 3 == 0, length > header, at + length <= n else { return nil }
    let these = AdtsFormat(rateIndex: rateIndex, channels: channels)
    if let format, format != these { return nil }
    format = these
    ranges.append(at + header ..< at + length)
    at += length
  }
  guard let format, Double(ranges.count * 1024) <= maxAudioPieceSeconds * Double(format.rate) else { return nil }
  return (ranges, format)
}

// The description of the AAC the pieces hold, with the configuration of its stream (MPEG-4 elementary stream descriptor).
private func audioDescription(_ format: AdtsFormat) throws -> CMAudioFormatDescription {
  let config: [UInt8] = [UInt8(2 << 3 | format.rateIndex >> 1), UInt8((format.rateIndex & 1) << 7 | format.channels << 3)]
  let cookie: [UInt8] = [0x03, 25, 0, 0, 0,                                  // stream descriptor, its length, id, flags
    0x04, 17, 0x40, 0x15] + [UInt8](repeating: 0, count: 11) + [               // decoder: AAC, audio, no buffer size or rates said
    0x05, 2, config[0], config[1],                                           // the configuration of the codec
    0x06, 1, 0x02]                                                           // packaging in the file
  var description = AudioStreamBasicDescription(mSampleRate: Double(format.rate), mFormatID: kAudioFormatMPEG4AAC,
    mFormatFlags: 2, mBytesPerPacket: 0, mFramesPerPacket: 1024, mBytesPerFrame: 0, mChannelsPerFrame: UInt32(format.channels), mBitsPerChannel: 0, mReserved: 0)
  var layout = AudioChannelLayout()
  layout.mChannelLayoutTag = format.channels == 1 ? kAudioChannelLayoutTag_Mono : kAudioChannelLayoutTag_Stereo
  var made: CMAudioFormatDescription?
  let status = cookie.withUnsafeBytes { raw in
    CMAudioFormatDescriptionCreate(allocator: nil, asbd: &description, layoutSize: MemoryLayout<AudioChannelLayout>.size, layout: &layout,
      magicCookieSize: cookie.count, magicCookie: raw.baseAddress, extensions: nil, formatDescriptionOut: &made)
  }
  guard status == noErr, let made else { throw VideoError(message: "The sound of this video is not as expected.") }
  return made
}

private func videoDescription(sps: Data, pps: Data, width: Int, height: Int) throws -> CMVideoFormatDescription {
  var format: CMVideoFormatDescription?
  let status = sps.withUnsafeBytes { s in
    pps.withUnsafeBytes { p -> OSStatus in
      let pointers = [s.bindMemory(to: UInt8.self).baseAddress!, p.bindMemory(to: UInt8.self).baseAddress!]
      let sizes = [sps.count, pps.count]
      return CMVideoFormatDescriptionCreateFromH264ParameterSets(allocator: nil, parameterSetCount: 2, parameterSetPointers: pointers, parameterSetSizes: sizes, nalUnitHeaderLength: 4, formatDescriptionOut: &format)
    }
  }
  guard status == noErr, let format else { throw VideoError(message: "The parameter sets are not valid.") }
  let size = CMVideoFormatDescriptionGetDimensions(format)
  guard Int(size.width) == width, Int(size.height) == height else { throw VideoError(message: "The picture is not of the size said.") }
  return format
}

// One AAC frame of silence in `format` (without its ADTS header), as the system's encoder makes it.
private func silentFrame(_ format: AdtsFormat) throws -> Data {
  let failed = VideoError(message: "The sound of this video could not be kept.")
  guard let pcm = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(format.rate), channels: AVAudioChannelCount(format.channels), interleaved: true),
    let aac = AVAudioFormat(settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: format.rate, AVNumberOfChannelsKey: format.channels]),
    let converter = AVAudioConverter(from: pcm, to: aac),
    let quiet = AVAudioPCMBuffer(pcmFormat: pcm, frameCapacity: 1024) else { throw failed }
  quiet.frameLength = 1024
  memset(quiet.audioBufferList.pointee.mBuffers.mData!, 0, Int(quiet.audioBufferList.pointee.mBuffers.mDataByteSize))
  let out = AVAudioCompressedBuffer(format: aac, packetCapacity: 1, maximumPacketSize: converter.maximumOutputPacketSize)
  var frame = Data()
  // The first frames the encoder gives are its start-up; the one after them is the steady silence.
  for _ in 0 ..< 8 {
    var error: NSError?
    var given = false
    let status = converter.convert(to: out, error: &error) { _, input in
      if given { input.pointee = .noDataNow; return nil }
      given = true
      input.pointee = .haveData
      return quiet
    }
    guard status != .error else { throw failed }
    if out.byteLength > 0 { frame = Data(bytes: out.data, count: Int(out.byteLength)) }
  }
  guard !frame.isEmpty, frame.count <= 1024 else { throw failed }
  return frame
}

private func block(_ data: Data) throws -> CMBlockBuffer {
  var made: CMBlockBuffer?
  guard CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: data.count, blockAllocator: nil, customBlockSource: nil, offsetToData: 0, dataLength: data.count, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &made) == noErr, let buffer = made else { throw VideoError(message: "Out of memory.") }
  let copied = data.withUnsafeBytes { CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: buffer, offsetIntoDestination: 0, dataLength: data.count) }
  guard copied == noErr else { throw VideoError(message: "Out of memory.") }
  return buffer
}

private func videoSample(_ frame: Data, _ format: CMVideoFormatDescription, at time: CMTime, lasting duration: CMTime, key: Bool) throws -> CMSampleBuffer {
  var timing = CMSampleTimingInfo(duration: duration, presentationTimeStamp: time, decodeTimeStamp: time)
  var size = frame.count
  var made: CMSampleBuffer?
  guard CMSampleBufferCreateReady(allocator: nil, dataBuffer: try block(frame), formatDescription: format, sampleCount: 1, sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleSizeEntryCount: 1, sampleSizeArray: &size, sampleBufferOut: &made) == noErr, let sample = made else { throw VideoError(message: "Out of memory.") }
  if !key, let list = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true), CFArrayGetCount(list) > 0 {
    let attachments = unsafeBitCast(CFArrayGetValueAtIndex(list, 0), to: CFMutableDictionary.self)
    CFDictionarySetValue(attachments, Unmanaged.passUnretained(kCMSampleAttachmentKey_NotSync).toOpaque(), Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
  }
  return sample
}

private func audioSample(_ frame: Data, _ format: CMAudioFormatDescription, at time: CMTime) throws -> CMSampleBuffer {
  var description = AudioStreamPacketDescription(mStartOffset: 0, mVariableFramesInPacket: 0, mDataByteSize: UInt32(frame.count))
  var made: CMSampleBuffer?
  guard CMAudioSampleBufferCreateReadyWithPacketDescriptions(allocator: nil, dataBuffer: try block(frame), formatDescription: format, sampleCount: 1, presentationTimeStamp: time, packetDescriptions: &description, sampleBufferOut: &made) == noErr, let sample = made else { throw VideoError(message: "Out of memory.") }
  return sample
}

// The groups of video (frames as the encoder wrote them) and the pieces of sound written as an mp4 at `target`, which a
// file already there gives way to. Group i starts at i * 1.024 s and its frames share that time equally. Piece i of sound
// (AAC in ADTS, one or more frames, or none) is meant to start at the same time, its frames following one another. The file
// holds one unbroken run of AAC frames, so a piece with no sound is made up with frames of silence to its length (as near as
// a whole number of AAC frames allows), and a piece that runs past the start of the next pushes the later sound back by as much.
// The first 2112 samples of the sound (the start-up of an AAC encoder) are left out of the time line, so that the sound is heard in
// step with the picture. Sound after the last piece is not added, and a file with no sound at all has only a picture.
func muxVideo(target: URL, sps: Data, pps: Data, width: Int, height: Int, groups: [[Data]], audio: [Data]) throws {
  // All of this is checked before anything is allocated for the file.
  guard target.isFileURL, width >= 1, width <= maxSide, height >= 1, height <= maxSide,
    !groups.isEmpty, groups.count <= maxMuxGroups, audio.count <= groups.count,
    !sps.isEmpty, sps.count <= 255, !pps.isEmpty, pps.count <= 255 else { throw VideoError(message: "This is not a video to keep.") }
  var total = sps.count + pps.count
  for group in groups {
    guard !group.isEmpty, group.count <= maxFramesInGroup else { throw VideoError(message: "This is not a video to keep.") }
    for frame in group {
      guard !frame.isEmpty, frame.count <= maxFrameBytes, isAVCC(frame) else { throw VideoError(message: "A frame of this video is not as expected.") }
      total += frame.count
    }
  }
  var pieces: [[Range<Int>]] = []
  var sound: AdtsFormat?
  for piece in audio {
    if piece.isEmpty { pieces.append([]); continue }
    guard let found = adtsFrames(piece), sound == nil || sound == found.format else { throw VideoError(message: "The sound of this video is not as expected.") }
    sound = found.format
    pieces.append(found.ranges)
    total += piece.count
  }
  guard total <= maxMuxBytes else { throw VideoError(message: "This video is too large to keep.") }

  let picture = try videoDescription(sps: sps, pps: pps, width: width, height: height)
  let heard = try sound.map { try audioDescription($0) }

  // Times: the video in 90000ths of a second (a group is 92160 of them), the sound in samples.
  let groupTicks = 92160
  var videoTimes: [(group: Int, frame: Int, at: Int, lasting: Int)] = []
  for (g, group) in groups.enumerated() {
    for f in 0 ..< group.count {
      let from = g * groupTicks + f * groupTicks / group.count
      let to = g * groupTicks + (f + 1) * groupTicks / group.count
      videoTimes.append((g, f, from, to - from))
    }
  }
  // The sound as one run of AAC frames, each 1024 samples long: a piece of it, or (piece -1) silence.
  var soundPlan: [(piece: Int, frame: Int)] = []
  if let sound {
    for (i, ranges) in pieces.enumerated() where !ranges.isEmpty {
      let wanted = Int((Double(i) * groupSeconds * Double(sound.rate) / 1024).rounded())
      while soundPlan.count < wanted { soundPlan.append((-1, 0)) }
      for f in 0 ..< ranges.count { soundPlan.append((i, f)) }
    }
  }
  let silence = try soundPlan.contains(where: { $0.piece < 0 }) ? silentFrame(sound!) : Data()

  let directory = target.deletingLastPathComponent()
  let temporary = directory.appendingPathComponent(".steganoscope-mux-\(UUID().uuidString).mp4")
  defer { try? FileManager.default.removeItem(at: temporary) }
  let writer = try AVAssetWriter(outputURL: temporary, fileType: .mp4)
  let pictureInput = AVAssetWriterInput(mediaType: .video, outputSettings: nil, sourceFormatHint: picture)
  pictureInput.expectsMediaDataInRealTime = false
  pictureInput.mediaTimeScale = 90000
  writer.add(pictureInput)
  var soundInput: AVAssetWriterInput?
  if let heard {
    let input = AVAssetWriterInput(mediaType: .audio, outputSettings: nil, sourceFormatHint: heard)
    input.expectsMediaDataInRealTime = false
    writer.add(input)
    soundInput = input
  }
  guard writer.startWriting() else { throw writer.error ?? VideoError(message: "This video could not be written.") }
  writer.startSession(atSourceTime: .zero)

  // Each track is handed to the writer whenever it asks for more, as it asks, so that the two are woven as the writer sees fit.
  let lock = NSLock()
  var problem: Error?
  let feeding = DispatchGroup()
  func feed(_ input: AVAssetWriterInput, count: Int, label: String, _ make: @escaping (Int) throws -> CMSampleBuffer) {
    feeding.enter()
    var next = 0
    input.requestMediaDataWhenReady(on: DispatchQueue(label: label)) {
      while input.isReadyForMoreMediaData && next < count {
        lock.lock(); let failed = problem != nil; lock.unlock()
        if failed { next = count; break }
        do {
          guard input.append(try make(next)) else { throw writer.error ?? VideoError(message: "This video could not be written.") }
        } catch {
          lock.lock(); problem = problem ?? error; lock.unlock()
          next = count
          break
        }
        next += 1
      }
      if next >= count {
        input.markAsFinished()
        feeding.leave()
      }
    }
  }
  feed(pictureInput, count: videoTimes.count, label: "steganoscope.mux.video") { i in
    let t = videoTimes[i]
    return try videoSample(groups[t.group][t.frame], picture, at: CMTime(value: CMTimeValue(t.at), timescale: 90000), lasting: CMTime(value: CMTimeValue(t.lasting), timescale: 90000), key: t.frame == 0)
  }
  if let soundInput, let heard, let sound {
    feed(soundInput, count: soundPlan.count, label: "steganoscope.mux.sound") { i in
      let at = CMTime(value: CMTimeValue(i * 1024 - aacStartUp), timescale: CMTimeScale(sound.rate))
      let t = soundPlan[i]
      if t.piece < 0 { return try audioSample(silence, heard, at: at) }
      let range = pieces[t.piece][t.frame]
      let piece = audio[t.piece]
      return try audioSample(Data(piece[piece.startIndex + range.lowerBound ..< piece.startIndex + range.upperBound]), heard, at: at)
    }
  }
  feeding.wait()
  if let problem {
    writer.cancelWriting()
    throw problem
  }
  let done = DispatchSemaphore(value: 0)
  writer.finishWriting { done.signal() }
  done.wait()
  guard writer.status == .completed else { throw writer.error ?? VideoError(message: "This video could not be written.") }

  if FileManager.default.fileExists(atPath: target.path) {
    _ = try FileManager.default.replaceItemAt(target, withItemAt: temporary)
  } else {
    try FileManager.default.moveItem(at: temporary, to: target)
  }
}
