// The JavaScript face of this module (../index.ts); the work is in Pages.swift.
import ExpoModulesCore

public class SteganoscopePagesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SteganoscopePages")

    AsyncFunction("count") { (source: URL) -> Int in
      try pdfPageCount(source)
    }
    AsyncFunction("render") { (source: URL, index: Int, side: Int, target: URL) in
      try renderPdfPage(source, index: index, side: side, target: target)
    }
  }
}
