// The sound of the greeting, as samples and nothing more: plays what it is given and keeps the last seconds the microphone
// heard, as 16-bit mono. What the samples mean is in src/lib/chirp.ts. The microphone is used without the phone's
// voice processing (measurement mode), which would otherwise filter out what is above the voice.
import AVFoundation

final class Greeting {
  static let kept = 16.0 // seconds of recording kept
  static let longest = 20.0 // seconds of sound that may be queued to play

  private let engine = AVAudioEngine()
  private let node = AVAudioPlayerNode()
  private var attached = false
  private var listening = false
  private var ring: [Int16] = []
  private var rate = 48000.0
  private let lock = NSLock()

  private func prepare() throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .mixWithOthers])
    try session.setActive(true)
    if !attached {
      engine.attach(node)
      attached = true
    }
  }

  // The rate the speaker runs at, which is what the sound should be made at.
  func outputRate() throws -> Int {
    try prepare()
    return Int(engine.outputNode.outputFormat(forBus: 0).sampleRate)
  }

  func play(_ pcm: Data, _ rate: Int) throws {
    let frames = pcm.count / 2
    guard rate >= 8000, rate <= 192000, frames > 0, Double(frames) <= Double(rate) * Greeting.longest else {
      throw NSError(domain: "Greeting", code: 1, userInfo: [NSLocalizedDescriptionKey: "sound of a wrong size"])
    }
    try prepare()
    guard let format = AVAudioFormat(standardFormatWithSampleRate: Double(rate), channels: 1),
          let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)),
          let out = buffer.floatChannelData?[0] else {
      throw NSError(domain: "Greeting", code: 2, userInfo: [NSLocalizedDescriptionKey: "no buffer"])
    }
    buffer.frameLength = AVAudioFrameCount(frames)
    pcm.withUnsafeBytes { raw in
      let samples = raw.bindMemory(to: Int16.self)
      for i in 0..<frames { out[i] = Float(Int16(littleEndian: samples[i])) / 32768 }
    }
    engine.connect(node, to: engine.mainMixerNode, format: format)
    if !engine.isRunning { try engine.start() }
    node.scheduleBuffer(buffer, completionHandler: nil)
    node.play()
  }

  func startListening() throws {
    if listening { return }
    try prepare()
    let input = engine.inputNode
    let format = input.inputFormat(forBus: 0)
    guard format.sampleRate >= 40000, format.channelCount >= 1 else {
      throw NSError(domain: "Greeting", code: 3, userInfo: [NSLocalizedDescriptionKey: "this microphone cannot hear the band"])
    }
    lock.lock()
    rate = format.sampleRate
    ring = []
    lock.unlock()
    input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in self?.keep(buffer) }
    if !engine.isRunning { try engine.start() }
    listening = true
  }

  private func keep(_ buffer: AVAudioPCMBuffer) {
    guard let channel = buffer.floatChannelData?[0] else { return }
    let n = Int(buffer.frameLength)
    lock.lock()
    defer { lock.unlock() }
    ring.reserveCapacity(Int(rate * Greeting.kept) + n)
    for i in 0..<n { ring.append(Int16(max(-1, min(1, channel[i])) * 32767)) }
    let most = Int(rate * Greeting.kept)
    if ring.count > most { ring.removeFirst(ring.count - most) }
  }

  // What was heard lately, as little-endian 16-bit samples, and the rate they were recorded at.
  func heard() -> [String: Any] {
    lock.lock()
    defer { lock.unlock() }
    var bytes = Data(capacity: ring.count * 2)
    for s in ring { var v = s.littleEndian; withUnsafeBytes(of: &v) { bytes.append(contentsOf: $0) } }
    return ["rate": Int(rate), "samples": bytes]
  }

  func stopListening() {
    if listening { engine.inputNode.removeTap(onBus: 0) }
    listening = false
    lock.lock()
    ring = []
    lock.unlock()
  }

  func close() {
    stopListening()
    node.stop()
    engine.stop()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}
