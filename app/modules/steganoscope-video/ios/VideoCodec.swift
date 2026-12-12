// Video for broadcasting: a clip is read, made small and written again as H.264 in groups of one key frame and the frames
// that follow it, each group 1.024 seconds long (as long as a piece of sound, so that the two stay together). A viewer
// gets the groups one at a time and decodes each on its own: it needs only the two parameter sets and that group's frames.
// This file has no dependency on the app, so it is tested on its own (see docs/development.md).
import AVFoundation
import CoreGraphics
import CoreVideo
import ImageIO
import VideoToolbox

struct VideoError: LocalizedError {
  let message: String
  var errorDescription: String? { message }
}

// Bounds, checked before anything is made of what comes in (they are the same in src/lib/videogroup.ts and videorungs.ts).
let groupSeconds = 1.024
let maxFramesInGroup = 30
let maxSide = 640
let maxFrameBytes = 65535

struct EncodedVideo {
  var width: Int
  var height: Int
  var sps: Data
  var pps: Data
  var seconds: Double   // how long the whole clip is, whether or not all of it was made
  var groups: [[Data]]  // for each group, its frames, each as the encoder wrote it: every NAL unit behind four bytes of its length
}

// The system's calls that read a file are asynchronous (the old ones, which waited, are going away). The work here goes in one
// thread that waits for each, as it already waits for the writer, so what is asked and in what order does not change.
private final class Waited<T>: @unchecked Sendable {
  var result: Result<T, Error>?
}
private func waiting<T>(_ work: @escaping @Sendable () async throws -> T) throws -> T {
  let box = Waited<T>(), done = DispatchSemaphore(value: 0)
  Task.detached {
    do { box.result = .success(try await work()) } catch { box.result = .failure(error) }
    done.signal()
  }
  done.wait()
  return try box.result!.get()
}

private func even(_ x: Double) -> Int { max(2, Int((x / 2).rounded()) * 2) }

private func pixelBuffer(_ image: CGImage, _ w: Int, _ h: Int) -> CVPixelBuffer? {
  var made: CVPixelBuffer?
  CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary, &made)
  guard let buffer = made else { return nil }
  CVPixelBufferLockBaseAddress(buffer, [])
  defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
  guard let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: w, height: h, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return nil }
  context.interpolationQuality = .high
  context.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
  return buffer
}

private func bytes(of sample: CMSampleBuffer) -> Data? {
  guard let block = CMSampleBufferGetDataBuffer(sample) else { return nil }
  let n = CMBlockBufferGetDataLength(block)
  var data = Data(count: n)
  let status = data.withUnsafeMutableBytes { CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: n, destination: $0.baseAddress!) }
  return status == noErr ? data : nil
}

// The clip at `source` made `longSide` points on its longer side (never larger than it is), `frames` frames to each group of
// 1.024 seconds, at about `kbps` kbit/s, a clip of more than `maxGroups` groups is refused. The first picture goes to `poster` as a PNG, if given.
// With `take` above 0 only that many groups are made, for a sample of the clip; `seconds` says how long the whole is.
func encodeVideo(_ source: URL, longSide: Int, frames: Int, kbps: Int, maxGroups: Int, poster: URL?, take: Int = 0) throws -> EncodedVideo {
  guard frames >= 1, frames <= maxFramesInGroup, longSide >= 16, longSide <= maxSide, maxGroups >= 1 else { throw VideoError(message: "This video cannot be made that way.") }
  let asset = AVURLAsset(url: source)
  // A file that cannot be read has no tracks, and is told so in the same words.
  guard let track = try? waiting({ try await asset.loadTracks(withMediaType: .video).first }) else { throw VideoError(message: "There is no picture in this file.") }
  let (naturalSize, transform) = try waiting { try await track.load(.naturalSize, .preferredTransform) }
  let natural = naturalSize.applying(transform)
  let sw = abs(natural.width), sh = abs(natural.height)
  let length = try waiting { try await asset.load(.duration) }.seconds
  guard sw >= 1, sh >= 1, length.isFinite, length > 0 else { throw VideoError(message: "This video could not be read.") }
  let scale = min(1, Double(longSide) / Double(max(sw, sh)))
  let width = even(Double(sw) * scale), height = even(Double(sh) * scale)
  let whole = max(1, Int(length / groupSeconds))
  guard whole <= maxGroups else { throw VideoError(message: "This video is longer than about a minute.") }
  let groups = take > 0 ? min(take, whole) : whole

  let generator = AVAssetImageGenerator(asset: asset)
  generator.appliesPreferredTrackTransform = true
  generator.maximumSize = CGSize(width: width, height: height)
  generator.requestedTimeToleranceBefore = .zero
  generator.requestedTimeToleranceAfter = .zero

  let temporary = URL(fileURLWithPath: NSTemporaryDirectory() + "steganoscope-video-\(UUID().uuidString).mp4")
  defer { try? FileManager.default.removeItem(at: temporary) }
  let writer = try AVAssetWriter(outputURL: temporary, fileType: .mp4)
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
    AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: kbps * 1000, AVVideoMaxKeyFrameIntervalKey: frames,
      AVVideoProfileLevelKey: AVVideoProfileLevelH264BaselineAutoLevel, AVVideoAllowFrameReorderingKey: false] as [String: Any]])
  let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height])
  writer.add(input)
  guard writer.startWriting() else { throw writer.error ?? VideoError(message: "This video could not be written.") }
  writer.startSession(atSourceTime: .zero)
  let last = length - 0.05
  for k in 0 ..< groups * frames {
    while !input.isReadyForMoreMediaData { usleep(1000) }
    let t = min(max(0, last), Double(k) * groupSeconds / Double(frames))
    let at = CMTime(seconds: t, preferredTimescale: 600)
    guard let image = try? waiting({ try await generator.image(at: at).image }), let buffer = pixelBuffer(image, width, height) else {
      throw VideoError(message: "A picture of this video could not be read.")
    }
    if k == 0, let poster, let out = CGImageDestinationCreateWithURL(poster as CFURL, "public.png" as CFString, 1, nil) {
      CGImageDestinationAddImage(out, image, nil)
      CGImageDestinationFinalize(out)
    }
    guard adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(k), timescale: CMTimeScale(frames))) else { throw writer.error ?? VideoError(message: "This video could not be written.") }
  }
  input.markAsFinished()
  let done = DispatchSemaphore(value: 0)
  writer.finishWriting { done.signal() }
  done.wait()
  guard writer.status == .completed else { throw writer.error ?? VideoError(message: "This video could not be written.") }

  // What the encoder wrote, read back untouched.
  let written = AVURLAsset(url: temporary)
  guard let out = try? waiting({ try await written.loadTracks(withMediaType: .video).first }), let format = try? waiting({ try await out.load(.formatDescriptions).first }) else { throw VideoError(message: "This video could not be read back.") }
  let reader = try AVAssetReader(asset: written)
  let output = AVAssetReaderTrackOutput(track: out, outputSettings: nil)
  reader.add(output)
  guard reader.startReading() else { throw reader.error ?? VideoError(message: "This video could not be read back.") }
  var samples: [(data: Data, key: Bool)] = []
  while let sample = output.copyNextSampleBuffer() {
    if !CMSampleBufferGetPresentationTimeStamp(sample).seconds.isFinite || CMSampleBufferGetTotalSampleSize(sample) == 0 { continue }
    guard let data = bytes(of: sample), data.count <= maxFrameBytes else { throw VideoError(message: "A frame of this video is too large.") }
    let attachments = (CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]])?.first
    samples.append((data, attachments?[kCMSampleAttachmentKey_NotSync] as? Bool != true))
  }
  guard samples.count == groups * frames else { throw VideoError(message: "The encoder left frames out.") }
  var grouped: [[Data]] = []
  for g in 0 ..< groups {
    let these = Array(samples[g * frames ..< (g + 1) * frames])
    guard these[0].key else { throw VideoError(message: "A group does not begin with a key frame.") }
    grouped.append(these.map { $0.data })
  }
  var spsPointer: UnsafePointer<UInt8>?, ppsPointer: UnsafePointer<UInt8>?
  var spsSize = 0, ppsSize = 0
  guard CMVideoFormatDescriptionGetH264ParameterSetAtIndex(format, parameterSetIndex: 0, parameterSetPointerOut: &spsPointer, parameterSetSizeOut: &spsSize, parameterSetCountOut: nil, nalUnitHeaderLengthOut: nil) == noErr,
    CMVideoFormatDescriptionGetH264ParameterSetAtIndex(format, parameterSetIndex: 1, parameterSetPointerOut: &ppsPointer, parameterSetSizeOut: &ppsSize, parameterSetCountOut: nil, nalUnitHeaderLengthOut: nil) == noErr,
    let sps = spsPointer, let pps = ppsPointer, spsSize > 0, spsSize <= 255, ppsSize > 0, ppsSize <= 255 else { throw VideoError(message: "The parameter sets of this video are not as expected.") }
  return EncodedVideo(width: width, height: height, sps: Data(bytes: sps, count: spsSize), pps: Data(bytes: pps, count: ppsSize), seconds: length, groups: grouped)
}

// Whether `frame` is whole NAL units, each behind four bytes of its length, with nothing left over.
func isAVCC(_ frame: Data) -> Bool {
  var at = 0
  let n = frame.count
  while at < n {
    guard at + 4 <= n else { return false }
    let length = (Int(frame[frame.startIndex + at]) << 24) | (Int(frame[frame.startIndex + at + 1]) << 16) | (Int(frame[frame.startIndex + at + 2]) << 8) | Int(frame[frame.startIndex + at + 3])
    guard length > 0, at + 4 + length <= n else { return false }
    at += 4 + length
  }
  return n > 0
}

// The frames of one group as pictures, in order, each `width * height * 4` bytes of BGRA with no padding. Throws, and makes
// nothing, for what is not a group of the size said: sizes and counts are checked first.
func decodeGroup(sps: Data, pps: Data, frames: [Data], width: Int, height: Int) throws -> [Data] {
  guard width >= 1, height >= 1, width <= maxSide, height <= maxSide, !frames.isEmpty, frames.count <= maxFramesInGroup,
    !sps.isEmpty, sps.count <= 255, !pps.isEmpty, pps.count <= 255,
    frames.allSatisfy({ $0.count <= maxFrameBytes && isAVCC($0) }) else { throw VideoError(message: "This is not a group of video.") }
  var format: CMVideoFormatDescription?
  let made = sps.withUnsafeBytes { s in
    pps.withUnsafeBytes { p -> OSStatus in
      let pointers = [s.bindMemory(to: UInt8.self).baseAddress!, p.bindMemory(to: UInt8.self).baseAddress!]
      let sizes = [sps.count, pps.count]
      return CMVideoFormatDescriptionCreateFromH264ParameterSets(allocator: nil, parameterSetCount: 2, parameterSetPointers: pointers, parameterSetSizes: sizes, nalUnitHeaderLength: 4, formatDescriptionOut: &format)
    }
  }
  guard made == noErr, let description = format else { throw VideoError(message: "The parameter sets are not valid.") }
  var session: VTDecompressionSession?
  guard VTDecompressionSessionCreate(allocator: nil, formatDescription: description, decoderSpecification: nil,
    imageBufferAttributes: [kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA] as CFDictionary, outputCallback: nil, decompressionSessionOut: &session) == noErr,
    let decoder = session else { throw VideoError(message: "This video cannot be decoded here.") }
  defer { VTDecompressionSessionInvalidate(decoder) }
  var pictures = [Data?](repeating: nil, count: frames.count)
  let lock = NSLock()
  var problem: Error?
  for (i, frame) in frames.enumerated() {
    var block: CMBlockBuffer?
    guard CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: frame.count, blockAllocator: nil, customBlockSource: nil, offsetToData: 0, dataLength: frame.count, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block) == noErr, let buffer = block else { throw VideoError(message: "Out of memory.") }
    let copied = frame.withUnsafeBytes { CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: buffer, offsetIntoDestination: 0, dataLength: frame.count) }
    guard copied == noErr else { throw VideoError(message: "Out of memory.") }
    var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMTime(value: CMTimeValue(i), timescale: 1000), decodeTimeStamp: .invalid)
    var size = frame.count
    var sample: CMSampleBuffer?
    guard CMSampleBufferCreateReady(allocator: nil, dataBuffer: buffer, formatDescription: description, sampleCount: 1, sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleSizeEntryCount: 1, sampleSizeArray: &size, sampleBufferOut: &sample) == noErr, let ready = sample else { throw VideoError(message: "Out of memory.") }
    VTDecompressionSessionDecodeFrame(decoder, sampleBuffer: ready, flags: [], infoFlagsOut: nil) { status, _, image, time, _ in
      lock.lock(); defer { lock.unlock() }
      guard status == noErr, let image else { problem = problem ?? VideoError(message: "A frame could not be decoded."); return }
      guard CVPixelBufferGetWidth(image) == width, CVPixelBufferGetHeight(image) == height else { problem = problem ?? VideoError(message: "A frame is not of the size said."); return }
      let index = Int(time.value)
      guard index >= 0, index < pictures.count else { return }
      CVPixelBufferLockBaseAddress(image, .readOnly)
      defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
      guard let base = CVPixelBufferGetBaseAddress(image) else { return }
      let stride = CVPixelBufferGetBytesPerRow(image)
      var out = Data(count: width * height * 4)
      out.withUnsafeMutableBytes { dst in
        for row in 0 ..< height { memcpy(dst.baseAddress! + row * width * 4, base + row * stride, width * 4) }
      }
      pictures[index] = out
    }
  }
  VTDecompressionSessionWaitForAsynchronousFrames(decoder)
  lock.lock(); defer { lock.unlock() }
  if let problem { throw problem }
  guard pictures.allSatisfy({ $0 != nil }) else { throw VideoError(message: "Frames are missing from the group.") }
  return pictures.map { $0! }
}
