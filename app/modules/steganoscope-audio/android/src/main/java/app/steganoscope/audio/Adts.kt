// ADTS: the 7-byte header in front of each AAC frame.
package app.steganoscope.audio

val RATES = intArrayOf(96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350)

class Frame(val offset: Int, val length: Int, val rate: Int, val channels: Int, val config: ByteArray)

// The frames of a piece, without their headers. Stops at the first thing that is not one.
fun frames(data: ByteArray): List<Frame> {
  val out = ArrayList<Frame>()
  var p = 0
  fun at(i: Int) = data[p + i].toInt() and 0xff
  while (p + 7 <= data.size && at(0) == 0xff && at(1) and 0xf0 == 0xf0) {
    val head = if (at(1) and 1 == 1) 7 else 9
    val length = (at(3) and 3 shl 11) or (at(4) shl 3) or (at(5) shr 5)
    if (length <= head || p + length > data.size) break
    val type = (at(2) shr 6) + 1
    val rate = at(2) shr 2 and 15
    val channels = (at(2) and 1 shl 2) or (at(3) shr 6)
    if (rate >= RATES.size || channels !in 1..2) break
    val config = byteArrayOf((type shl 3 or (rate shr 1)).toByte(), (rate and 1 shl 7 or (channels shl 3)).toByte())
    out.add(Frame(p + head, length - head, RATES[rate], channels, config))
    p += length
  }
  return out
}

// The header for a mono AAC-LC frame of `payload` bytes.
fun header(payload: Int, rate: Int): ByteArray {
  val full = payload + 7
  val index = RATES.indexOf(rate)
  return byteArrayOf(
    0xff.toByte(), 0xf1.toByte(), (1 shl 6 or (index shl 2)).toByte(), (1 shl 6 or (full shr 11)).toByte(),
    (full shr 3).toByte(), (full and 7 shl 5 or 0x1f).toByte(), 0xfc.toByte(),
  )
}
