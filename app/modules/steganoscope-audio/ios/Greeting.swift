// The sound of the greeting, as samples and nothing more: plays what it is given and keeps the last seconds the microphone
// heard, as 16-bit mono. What the samples mean is in src/lib/chirp.ts. The microphone is used without the phone's
// voice processing (measurement mode), which would otherwise filter out what is above the voice.
import AVFoundation
import AudioToolbox

final class Greeting {
  static let kept = 16.0 // seconds of recording kept
  static let longest = 20.0 // seconds of sound that may be queued to play

  private let engine = AVAudioEngine()
  private let node = AVAudioPlayerNode()
  private var attached = false
  private var prepared = false
  private var wiredRate = 0.0 // the rate the player and the mixer were last joined to the output at; 0 before they are
  private var listening = false
  private var ring: [Int16] = []
  private var rate = 48000.0
  private let lock = NSLock()

  // Done once: setting the category again while the engine runs changes the route under it.
  private func prepare() throws {
    if prepared { return }
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .mixWithOthers])
    try session.setActive(true)
    // A system sound is otherwise silent while the microphone is in use, and the replay of a chirp (playAudible) is one.
    try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
    if !attached {
      engine.attach(node)
      attached = true
    }
    prepared = true
  }

  // Joins the player to the output, at the rate the speaker runs at, and always with the formats given: asking the engine
  // for the output's own format before it has run gives 0 Hz, which it refuses. Done before the engine starts, and again,
  // with the engine stopped for the moment, only if the rate changes: nodes are not joined while it runs.
  private func wire(_ sampleRate: Double) throws {
    if wiredRate == sampleRate { return }
    guard let mono = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1),
          let stereo = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 2) else {
      throw NSError(domain: "Greeting", code: 6, userInfo: [NSLocalizedDescriptionKey: "no format at \(sampleRate) Hz"])
    }
    let wasRunning = engine.isRunning
    if wasRunning { engine.stop() }
    engine.connect(node, to: engine.mainMixerNode, format: mono)
    engine.connect(engine.mainMixerNode, to: engine.outputNode, format: stereo)
    wiredRate = sampleRate
    if wasRunning { try engine.start() }
  }

  // The rate the speaker runs at, which is what the sound should be made at.
  // The output node says 0 Hz until the engine has run, so the rate is the session's, which is set once it is active.
  func outputRate() throws -> Int {
    try prepare()
    return Int(AVAudioSession.sharedInstance().sampleRate)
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
    try wire(Double(rate))
    if !engine.isRunning { try engine.start() }
    node.scheduleBuffer(buffer, completionHandler: nil)
    node.play()
  }

  // Sound meant to be heard, the replay of a chirp in the range of hearing (src/lib/chirp.ts, `replay`): played as a system sound, so that it
  // follows the silent switch, and the ringer's volume, and not the phone's media volume. The loudness it is to have is in the samples.
  func playAudible(_ pcm: Data, _ rate: Int) throws {
    let frames = pcm.count / 2
    guard rate >= 8000, rate <= 192000, frames > 0, Double(frames) <= Double(rate) * 10 else {
      throw NSError(domain: "Greeting", code: 4, userInfo: [NSLocalizedDescriptionKey: "sound of a wrong size"])
    }
    var wav = Data(capacity: 44 + pcm.count)
    func put(_ text: String) { wav.append(contentsOf: Array(text.utf8)) }
    func put32(_ v: UInt32) { var x = v.littleEndian; withUnsafeBytes(of: &x) { wav.append(contentsOf: $0) } }
    func put16(_ v: UInt16) { var x = v.littleEndian; withUnsafeBytes(of: &x) { wav.append(contentsOf: $0) } }
    put("RIFF"); put32(UInt32(36 + pcm.count)); put("WAVE"); put("fmt "); put32(16)
    put16(1); put16(1); put32(UInt32(rate)); put32(UInt32(rate * 2)); put16(2); put16(16)
    put("data"); put32(UInt32(pcm.count)); wav.append(pcm)
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("hello-\(UUID().uuidString).wav")
    try wav.write(to: url)
    var id: SystemSoundID = 0
    guard AudioServicesCreateSystemSoundID(url as CFURL, &id) == kAudioServicesNoError else {
      try? FileManager.default.removeItem(at: url)
      throw NSError(domain: "Greeting", code: 5, userInfo: [NSLocalizedDescriptionKey: "the system could not take the sound"])
    }
    AudioServicesPlaySystemSoundWithCompletion(id) {
      AudioServicesDisposeSystemSoundID(id)
      try? FileManager.default.removeItem(at: url)
    }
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
    try wire(AVAudioSession.sharedInstance().sampleRate) // the player is joined to the output before anything runs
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
    prepared = false
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}
