// Checks, on a Mac, that a short clip is read, made small and written as groups of one key frame and the frames after it
// (test/video.test.mjs compiles and runs it). The clip is made here, a moving square on a plain ground.
import AVFoundation
import CoreVideo

var failed = false
func check(_ ok: Bool, _ what: String) { if !ok { failed = true; print("FAIL \(what)") } }

// A clip of `seconds` seconds at 30 frames a second, `w` by `h`, written as H.264 in an .mp4.
func clip(_ url: URL, w: Int, h: Int, seconds: Int) throws {
  let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h])
  let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h])
  writer.add(input)
  guard writer.startWriting() else { throw writer.error! }
  writer.startSession(atSourceTime: .zero)
  for k in 0 ..< seconds * 30 {
    while !input.isReadyForMoreMediaData { usleep(1000) }
    var made: CVPixelBuffer?
    CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, nil, &made)
    let buffer = made!
    CVPixelBufferLockBaseAddress(buffer, [])
    let base = CVPixelBufferGetBaseAddress(buffer)!.assumingMemoryBound(to: UInt8.self), stride = CVPixelBufferGetBytesPerRow(buffer)
    let left = (k * 3) % (w - 40)
    for y in 0 ..< h { for x in 0 ..< w {
      let on = x >= left && x < left + 40 && y >= h / 2 - 20 && y < h / 2 + 20
      let p = base + y * stride + x * 4
      p[0] = on ? 40 : 200; p[1] = on ? 60 : 180; p[2] = on ? 230 : 160; p[3] = 255
    } }
    CVPixelBufferUnlockBaseAddress(buffer, [])
    adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(k), timescale: 30))
  }
  input.markAsFinished()
  let done = DispatchSemaphore(value: 0)
  writer.finishWriting { done.signal() }
  done.wait()
  if writer.status != .completed { throw writer.error! }
}

do {
  let dir = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("steganoscope-video-test-\(UUID().uuidString)")
  try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  defer { try? FileManager.default.removeItem(at: dir) }
  let source = dir.appendingPathComponent("in.mp4"), poster = dir.appendingPathComponent("poster.png")
  try clip(source, w: 320, h: 240, seconds: 3)

  // 3 seconds are two groups of 1.024 s (the rest is less than a group), 8 frames each, on a 160 by 120 picture.
  let made = try encodeVideo(source, longSide: 160, frames: 8, kbps: 60, maxGroups: 60, poster: poster)
  check(made.width == 160 && made.height == 120, "size is \(made.width)x\(made.height), wanted 160x120")
  check(made.groups.count == 2, "groups: \(made.groups.count), wanted 2")
  check(made.groups.allSatisfy { $0.count == 8 }, "each group holds 8 frames")
  check(made.groups.allSatisfy { $0.allSatisfy { isAVCC($0) } }, "every frame is whole NAL units behind their lengths")
  check(made.sps.count > 0 && made.sps.count <= 255 && made.pps.count > 0 && made.pps.count <= 255, "parameter sets are present and small")
  check(FileManager.default.fileExists(atPath: poster.path), "the poster picture was written")

  // A sample of a clip: only its first groups are made, and the length of the whole is told.
  let first = try encodeVideo(source, longSide: 160, frames: 8, kbps: 60, maxGroups: 60, poster: nil, take: 1)
  check(first.groups.count == 1, "a sample of 1 group has \(first.groups.count)")
  check(abs(first.seconds - 3) < 0.1, "and says the clip is \(first.seconds) seconds long, wanted 3")
  check(made.seconds > 2.9 && made.seconds < 3.1, "the whole says so too: \(made.seconds)")
  let more = try encodeVideo(source, longSide: 160, frames: 8, kbps: 60, maxGroups: 60, poster: nil, take: 9)
  check(more.groups.count == 2, "a sample longer than the clip is the clip: \(more.groups.count)")
  do { _ = try encodeVideo(source, longSide: 160, frames: 8, kbps: 60, maxGroups: 1, poster: nil, take: 1); check(false, "a clip too long is refused even for a sample") } catch {}

  // A picture larger than asked is made smaller; one smaller is not made larger.
  let same = try encodeVideo(source, longSide: 640, frames: 8, kbps: 60, maxGroups: 60, poster: nil)
  check(same.width == 320 && same.height == 240, "a small clip stays \(same.width)x\(same.height)")

  // Refused before anything is made: no frames, too many frames, too small, too large, a clip longer than the groups allowed.
  for (what, side, frames, groups) in [("no frames", 160, 0, 60), ("31 frames", 160, 31, 60), ("a side of 15", 15, 8, 60), ("a side of 641", 641, 8, 60), ("a limit of 1 group", 160, 8, 1), ("no groups", 160, 8, 0)] {
    do { _ = try encodeVideo(source, longSide: side, frames: frames, kbps: 60, maxGroups: groups, poster: nil); check(false, "\(what) was not refused") } catch {}
  }
  // A file that is not a video is refused.
  let text = dir.appendingPathComponent("not-a-video.mp4")
  try Data("hello".utf8).write(to: text)
  do { _ = try encodeVideo(text, longSide: 160, frames: 8, kbps: 60, maxGroups: 60, poster: nil); check(false, "a text file was not refused") } catch {}
} catch {
  failed = true
  print("FAIL \(error)")
}
print(failed ? "FAILED" : "ok")
exit(failed ? 1 : 0)
