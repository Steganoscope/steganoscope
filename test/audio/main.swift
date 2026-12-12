// Checks, on a Mac, that sound in the three rungs plays through one SoundDecoder whatever order the pieces come in
// (test/audio.test.mjs compiles and runs it).
import AVFoundation

var failed = false
func check(_ ok: Bool, _ what: String) { if !ok { failed = true; print("FAIL \(what)") } }

func wav(_ url: URL, seconds: Int) throws {
  let rate = 32000.0, n = Int(rate) * seconds
  var d = Data()
  func le<T: FixedWidthInteger>(_ v: T) { var x = v.littleEndian; d.append(Data(bytes: &x, count: MemoryLayout<T>.size)) }
  d.append("RIFF".data(using: .ascii)!); le(UInt32(36 + n * 2)); d.append("WAVEfmt ".data(using: .ascii)!)
  le(UInt32(16)); le(UInt16(1)); le(UInt16(1)); le(UInt32(rate)); le(UInt32(rate * 2)); le(UInt16(2)); le(UInt16(16))
  d.append("data".data(using: .ascii)!); le(UInt32(n * 2))
  for i in 0 ..< n { le(Int16(12000 * sin(Double(i) * 2 * .pi * 440 / rate))) }
  try d.write(to: url)
}

let adtsRates: [Double] = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
// The pieces of one second of an ADTS file, cut as app/src/lib/segments.ts does.
func pieces(_ b: [UInt8]) -> [Data] {
  var starts: [Int] = [], p = 0, rate = 0.0
  while p + 7 <= b.count, b[p] == 0xff, b[p + 1] & 0xf0 == 0xf0 {
    let length = Int(b[p + 3] & 3) << 11 | Int(b[p + 4]) << 3 | Int(b[p + 5]) >> 5
    rate = adtsRates[Int(b[p + 2] >> 2 & 15)]; starts.append(p); p += length
  }
  let per = Int(rate / 1000)
  var out: [Data] = [], i = 0
  while i < starts.count { out.append(Data(b[starts[i] ..< (i + per < starts.count ? starts[i + per] : p)])); i += per }
  return out
}

func rms(_ buffer: AVAudioPCMBuffer) -> Float {
  guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
  var sum: Float = 0
  for i in 0 ..< Int(buffer.frameLength) { sum += data[i] * data[i] }
  return (sum / Float(buffer.frameLength)).squareRoot()
}

do {
  let dir = FileManager.default.temporaryDirectory.appendingPathComponent("steganoscope-audio-test")
  try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  let source = dir.appendingPathComponent("s.wav")
  try wav(source, seconds: 6)
  try Data(repeating: 7, count: 4000).write(to: dir.appendingPathComponent("not-sound.bin"))
  var rungs: [[Data]] = []
  for (kbps, rate) in [(8, 8000), (16, 24000), (32, 32000)] {
    let target = dir.appendingPathComponent("r\(kbps).aac")
    _ = try shrink(source, target, 10, kbps, rate)
    rungs.append(pieces([UInt8](try Data(contentsOf: target))))
  }
  check(rungs.allSatisfy { $0.count >= 5 }, "each rung has pieces: \(rungs.map(\.count))")

  // A sample of a sound: only its first seconds are made, and the length of the whole is told.
  let whole = try shrink(source, dir.appendingPathComponent("whole.aac"), 10, 32, 32000)
  let sample = try shrink(source, dir.appendingPathComponent("sample.aac"), 10, 32, 32000, 2)
  check(whole["samples"] as? Int == 6 * 32000, "the whole sound is 6 seconds: \(String(describing: whole["samples"]))")
  check(sample["samples"] as? Int == 2 * 32000, "a sample of 2 seconds has 2 seconds: \(String(describing: sample["samples"]))")
  check(abs((sample["total"] as? Double ?? 0) - 6) < 0.05, "the sample says the sound is 6 seconds long: \(String(describing: sample["total"]))")
  check(abs((whole["total"] as? Double ?? 0) - 6) < 0.05, "and so does the whole")
  let sampleBytes = (try? Data(contentsOf: dir.appendingPathComponent("sample.aac")).count) ?? 0
  let wholeBytes = (try? Data(contentsOf: dir.appendingPathComponent("whole.aac")).count) ?? 0
  check(sampleBytes > 0 && sampleBytes * 2 < wholeBytes, "the sample is a third of the sound: \(sampleBytes) of \(wholeBytes)")
  let longer = try shrink(source, dir.appendingPathComponent("longer.aac"), 10, 32, 32000, 60)
  check(longer["samples"] as? Int == 6 * 32000, "a sample longer than the sound is the sound")

  // A clip's sound is read through the video framework as well, which opens what the sound-file reader cannot on the phone;
  // it gives what the plain route gives.
  let viaClip = try shrinkClip(source, dir.appendingPathComponent("clip.aac"), 10, 32, 32000)
  check(viaClip["samples"] as? Int == 6 * 32000, "a clip's sound is 6 seconds: \(String(describing: viaClip["samples"]))")
  check(abs((viaClip["total"] as? Double ?? 0) - 6) < 0.05, "and says so: \(String(describing: viaClip["total"]))")
  check((viaClip["wave"] as? [Int])?.count == 10 && (viaClip["wave"] as? [Int])?.max() ?? 0 > 0, "and has its wave")
  let clipSample = try shrinkClip(source, dir.appendingPathComponent("clip-sample.aac"), 10, 32, 32000, 2)
  check(clipSample["samples"] as? Int == 2 * 32000, "a sample of a clip's sound has 2 seconds: \(String(describing: clipSample["samples"]))")
  let clipLow = try shrinkClip(source, dir.appendingPathComponent("clip-low.aac"), 10, 8, 8000)
  check(pieces([UInt8](try Data(contentsOf: dir.appendingPathComponent("clip-low.aac")))).count >= 5 && clipLow["sampleRate"] as? Int == 8000, "at the plainest rung too")
  do { _ = try shrinkClip(dir.appendingPathComponent("not-sound.bin"), dir.appendingPathComponent("never.aac"), 10, 32, 32000); check(false, "a clip file with no sound is refused") }
  catch { check((error as NSError).localizedDescription.contains("no sound"), "a clip with no sound says so: \(error)") }

  // Pieces of different rungs, one after another, as the best rung that has arrived for each second.
  let order: [(Int, Int)] = [(0, 0), (2, 1), (1, 2), (0, 3), (2, 4), (2, 0), (0, 1), (1, 4)]
  let decoder = SoundDecoder()
  for (rung, piece) in order {
    do {
      guard let out = try decoder.decode(rungs[rung][piece]) else { check(false, "rung \(rung) piece \(piece) gave nothing"); continue }
      check(out.format.sampleRate == SoundDecoder.rate, "rung \(rung) piece \(piece) is at the one rate")
      let seconds = Double(out.frameLength) / SoundDecoder.rate
      check(seconds > 0.9 && seconds < 1.15, "rung \(rung) piece \(piece) is about a second long: \(seconds)")
      // The first piece of a rung heard after another is cut in on cold; from the second second on, the tone must be there.
      if piece > 0 { check(rms(out) > 0.05, "rung \(rung) piece \(piece) is not silent: \(rms(out))") }
    } catch { check(false, "rung \(rung) piece \(piece) threw: \(error)") }
  }
  // A piece that is not sound is refused with an error, and the decoder goes on after it.
  var refused = false
  do { _ = try decoder.decode(Data([1, 2, 3, 4, 5, 6, 7, 8])) } catch { refused = true }
  check(refused, "a piece that is not sound is refused")
  check((try? decoder.decode(rungs[2][1])) != nil, "and the decoder goes on afterwards")

  // A sound that cannot be read says which step failed and the system's code, so that the send log can tell why.
  let notSound = dir.appendingPathComponent("not-sound.bin")
  do { _ = try shrink(notSound, dir.appendingPathComponent("never.aac"), 10, 32, 32000); check(false, "a file that is not sound is refused") }
  catch {
    let said = (error as NSError).localizedDescription
    check(said.contains("opening"), "it says the step: \(said)")
    check(said.range(of: #"status -?\d+"#, options: .regularExpression) != nil, "it says the system's code: \(said)")
  }
} catch { failed = true; print("FAIL setup: \(error)") }

if failed { exit(1) }
print("audio: every rung plays through one decoder")
