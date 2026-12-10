// Plays pieces of ADTS sound as they are queued, through one decoder for each rate they come at (SoundDecoder.swift), so that
// one follows another without a gap.
import AVFoundation

final class Player {
  private struct Piece {
    let id: Int
    let tag: Int
    let seconds: Double
  }
  private let engine = AVAudioEngine()
  private let node = AVAudioPlayerNode()
  private let decoder = SoundDecoder()  // every piece comes out of it at one rate, whatever rung it is from
  private var started = false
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

  func play(_ piece: Data, _ tag: Int) throws {
    guard let output = try decoder.decode(piece), let format = decoder.format else { return }
    if !started {
      engine.connect(node, to: engine.mainMixerNode, format: format)
      try engine.start()
      if pausedAt == nil { node.play() }
      started = true
    }

    lock.lock()
    next += 1
    let id = next
    if pieces.isEmpty { since = Date() }
    pieces.append(Piece(id: id, tag: tag, seconds: Double(output.frameLength) / SoundDecoder.rate))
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
