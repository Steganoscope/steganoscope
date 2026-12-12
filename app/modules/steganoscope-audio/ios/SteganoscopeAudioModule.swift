// The JavaScript face of this module (../index.ts): one player at a time.
import AVFoundation
import ExpoModulesCore

public class SteganoscopeAudioModule: Module {
  private var player: Player?
  private var greeting: Greeting?
  private var muted = false

  public func definition() -> ModuleDefinition {
    Name("SteganoscopeAudio")

    AsyncFunction("shrink") { (source: URL, target: URL, bars: Int, kbps: Int, rate: Int, seconds: Int?) -> [String: Any] in
      try shrink(source, target, bars, kbps, rate, seconds ?? 0)
    }
    Function("play") { (piece: Data, tag: Int) throws in
      if self.player == nil {
        self.player = try Player()
        self.player?.setMuted(self.muted)
      }
      try self.player?.play(piece, tag)
    }
    Function("status") { () -> [String: Int] in
      self.player?.status() ?? ["tag": -1, "ms": 0, "ahead": 0]
    }
    Function("setMuted") { (value: Bool) in
      self.muted = value
      self.player?.setMuted(value)
    }
    Function("setPaused") { (value: Bool) in self.player?.setPaused(value) }
    Function("stop") {
      self.player?.close()
      self.player = nil
    }
    // How the phone's sound is set up right now, for the notes of a build made for measuring: what the session is for, at what rate and
    // volume, and where the sound goes and comes from.
    Function("sessionInfo") { () -> String in
      let s = AVAudioSession.sharedInstance()
      let out = s.currentRoute.outputs.map { $0.portType.rawValue }.joined(separator: "+")
      let into = s.currentRoute.inputs.map { $0.portType.rawValue }.joined(separator: "+")
      return "category=\(s.category.rawValue) mode=\(s.mode.rawValue) rate=\(Int(s.sampleRate)) volume=\(s.outputVolume) out=\(out) in=\(into)"
    }
    // The greeting (src/lib/chirp.ts): samples out and samples in, nothing more.
    Function("greetRate") { () throws -> Int in try self.greet().outputRate() }
    Function("greetPlay") { (pcm: Data, rate: Int) throws in try self.greet().play(pcm, rate) }
    Function("greetPlayAudible") { (pcm: Data, rate: Int) throws in try self.greet().playAudible(pcm, rate) }
    Function("greetListen") { () throws in try self.greet().startListening() }
    Function("greetHeard") { () -> [String: Any] in self.greeting?.heard() ?? ["rate": 0, "samples": Data()] }
    Function("greetStop") {
      self.greeting?.close()
      self.greeting = nil
    }
    OnDestroy {
      self.player?.close()
      self.greeting?.close()
    }
  }

  private func greet() -> Greeting {
    if greeting == nil { greeting = Greeting() }
    return greeting!
  }
}
