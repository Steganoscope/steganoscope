// The JavaScript face of this module (../index.ts); the work is in SigningKey.swift.
import ExpoModulesCore

public class SteganoscopeKeysModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SteganoscopeKeys")

    AsyncFunction("publicKey") { () -> Data in try SigningKey.device.publicKey() }
    AsyncFunction("sign") { (message: Data) -> Data in try SigningKey.device.sign(message) }
    AsyncFunction("verify") { (publicKey: Data, message: Data, signature: Data) -> Bool in
      SigningKey.verify(publicKey: publicKey, message: message, signature: signature)
    }
    AsyncFunction("isHardware") { () -> Bool in SigningKey.device.isHardware }
  }
}
