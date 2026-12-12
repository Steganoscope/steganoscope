// The JavaScript face of this module (../../index.ts): one player at a time.
package app.steganoscope.audio

import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SteganoscopeAudioModule : Module() {
  private var player: Player? = null
  private var muted = false

  private fun path(uri: String) = Uri.parse(uri).path ?: uri

  override fun definition() = ModuleDefinition {
    Name("SteganoscopeAudio")

    // The rate and the sample rate asked for are not used here: Android makes one rung (32 kbit/s).
    AsyncFunction("shrink") { source: String, target: String, bars: Int, _: Int, _: Int -> shrink(path(source), path(target), bars) }
    Function("play") { piece: ByteArray, tag: Int ->
      (player ?: Player().also { it.setMuted(muted); player = it }).play(piece, tag)
    }
    Function("status") { player?.status() ?: mapOf("tag" to -1, "ms" to 0, "ahead" to 0) }
    Function("setMuted") { value: Boolean -> muted = value; player?.setMuted(value) }
    Function("setPaused") { value: Boolean -> player?.setPaused(value) }
    Function("stop") { player?.close(); player = null }

    OnDestroy { player?.close() }
  }
}
