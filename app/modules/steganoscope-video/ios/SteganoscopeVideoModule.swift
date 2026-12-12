// The JavaScript face of this module (../index.ts); the work is in VideoCodec.swift.
import ExpoModulesCore

public class SteganoscopeVideoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SteganoscopeVideo")

    AsyncFunction("encode") { (source: URL, poster: URL, longSide: Int, frames: Int, kbps: Int, maxGroups: Int, take: Int?) -> [String: Any] in
      let made = try encodeVideo(source, longSide: longSide, frames: frames, kbps: kbps, maxGroups: maxGroups, poster: poster, take: take ?? 0)
      return ["width": made.width, "height": made.height, "seconds": made.seconds, "sps": made.sps, "pps": made.pps, "groups": made.groups]
    }
    AsyncFunction("decode") { (sps: Data, pps: Data, frames: [Data], width: Int, height: Int) -> [Data] in
      try decodeGroup(sps: sps, pps: pps, frames: frames, width: width, height: height)
    }
    AsyncFunction("mux") { (target: URL, sps: Data, pps: Data, width: Int, height: Int, groups: [[Data]], audio: [Data]) in
      try muxVideo(target: target, sps: sps, pps: pps, width: width, height: height, groups: groups, audio: audio)
    }
  }
}
