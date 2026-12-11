// The JavaScript face of this module (../../index.ts); the work is in SigningKey.kt.
package app.steganoscope.keys

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SteganoscopeKeysModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SteganoscopeKeys")

    AsyncFunction("publicKey") { -> SigningKey.publicKey() }
    AsyncFunction("sign") { message: ByteArray -> SigningKey.sign(message) }
    AsyncFunction("verify") { publicKey: ByteArray, message: ByteArray, signature: ByteArray ->
      SigningKey.verify(publicKey, message, signature)
    }
    AsyncFunction("isHardware") { -> SigningKey.isHardware() }
  }
}
