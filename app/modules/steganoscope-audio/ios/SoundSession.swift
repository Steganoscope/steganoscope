// The phone's one sound session, shared by the player of received sound and the greeting (its microphone and its chirps): both play and
// the greeting also records, and a session set for playing alone would take the microphone away from a phone that is playing what it
// receives. It is set up by the first of them to open it, once, and let go by the last to close.
import AVFoundation

enum SoundSession {
  private static let lock = NSLock()
  private static var users = 0

  static func open() throws {
    lock.lock()
    defer { lock.unlock() }
    if users == 0 {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .mixWithOthers])
      try session.setActive(true)
    }
    users += 1
  }

  static func close() {
    lock.lock()
    defer { lock.unlock() }
    guard users > 0 else { return }
    users -= 1
    if users == 0 { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
  }
}
