// The JavaScript face of this module (../index.ts): one player at a time.
import ExpoModulesCore

public class SteganoscopeAudioModule: Module {
  private var player: Player?
  private var muted = false

  public func definition() -> ModuleDefinition {
    Name("SteganoscopeAudio")

    AsyncFunction("shrink") { (source: URL, target: URL, bars: Int, kbps: Int, rate: Int) -> [String: Any] in
      try shrink(source, target, bars, kbps, rate)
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
    OnDestroy { self.player?.close() }
  }
}
