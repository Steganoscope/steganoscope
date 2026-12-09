// Any sound the phone can read, written anew as mono AAC in ADTS at 32 kbit/s, which the codes can
// carry faster than it plays. Its loudness is noted on the way, for the picture of it.
package app.steganoscope.audio

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.BufferedOutputStream
import java.io.File
import java.nio.ByteOrder
import kotlin.math.ceil
import kotlin.math.sqrt

private const val BITRATE = 32000
private const val WAIT = 10_000L

fun shrink(source: String, target: String, bars: Int): Map<String, Any> {
  val extractor = MediaExtractor()
  var decoder: MediaCodec? = null
  var encoder: MediaCodec? = null
  val out = BufferedOutputStream(File(target).outputStream())
  try {
    extractor.setDataSource(source)
    val track = (0 until extractor.trackCount).firstOrNull { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("audio/") }
      ?: throw Exception("There is no sound in this file.")
    extractor.selectTrack(track)
    val format = extractor.getTrackFormat(track)
    decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
    decoder.configure(format, null, null, 0)
    decoder.start()

    var rate = 0
    var channels = 1
    var float = false
    var every = 1 // one sample kept in this many, where the rate is too high for AAC
    var samples = 0L
    val loud = ArrayList<Double>() // one value for each tenth of a second
    var sum = 0.0
    var counted = 0
    var done = false

    val info = MediaCodec.BufferInfo()
    // Writes out what the encoder has ready.
    fun drain(wait: Long): Boolean {
      val enc = encoder!!
      while (true) {
        val i = enc.dequeueOutputBuffer(info, wait)
        if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) continue
        if (i < 0) return false
        if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
          val bytes = ByteArray(info.size)
          enc.getOutputBuffer(i)!!.apply { position(info.offset); get(bytes) }
          out.write(header(bytes.size, rate))
          out.write(bytes)
        }
        val end = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
        enc.releaseOutputBuffer(i, false)
        if (end) return true
      }
    }
    fun feed(pcm: ShortArray, count: Int, end: Boolean) {
      val enc = encoder!!
      var from = 0
      while (from < count || end) {
        val i = enc.dequeueInputBuffer(WAIT)
        if (i >= 0) {
          val buffer = enc.getInputBuffer(i)!!.apply { clear(); order(ByteOrder.nativeOrder()) }
          val n = minOf(count - from, buffer.remaining() / 2)
          buffer.asShortBuffer().put(pcm, from, n)
          val last = end && from + n == count
          enc.queueInputBuffer(i, 0, n * 2, samples * 1_000_000 / rate, if (last) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
          from += n
          samples += n
          if (last) return
        }
        drain(0)
      }
    }

    var inputDone = false
    while (!done) {
      if (!inputDone) {
        val i = decoder.dequeueInputBuffer(WAIT)
        if (i >= 0) {
          val n = extractor.readSampleData(decoder.getInputBuffer(i)!!, 0)
          if (n < 0) {
            decoder.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            inputDone = true
          } else {
            decoder.queueInputBuffer(i, 0, n, extractor.sampleTime, 0)
            extractor.advance()
          }
        }
      }
      val o = decoder.dequeueOutputBuffer(info, WAIT)
      if (o < 0) continue
      val end = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
      val size = info.size
      if (encoder == null && size > 0) {
        val f = decoder.getOutputFormat(o)
        val input = f.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        channels = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        float = f.containsKey(MediaFormat.KEY_PCM_ENCODING) && f.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
        every = maxOf(1, ceil(input / 48000.0).toInt())
        rate = input / every
        if (rate !in RATES) throw Exception("This sound has an unusual sample rate.")
        val aac = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1)
        aac.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        aac.setInteger(MediaFormat.KEY_BIT_RATE, BITRATE)
        aac.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
        encoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        encoder!!.configure(aac, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        encoder!!.start()
      }
      if (size > 0) {
        // To one channel of 16-bit samples.
        val buffer = decoder.getOutputBuffer(o)!!.apply { position(info.offset); limit(info.offset + size) }.slice().order(ByteOrder.nativeOrder())
        val total = size / (if (float) 4 else 2) / channels
        val mono = ShortArray(total / every)
        for (s in mono.indices) {
          var v = 0.0
          for (c in 0 until channels) {
            val at = s * every * channels + c
            v += if (float) buffer.getFloat(at * 4) * 32767.0 else buffer.getShort(at * 2).toDouble()
          }
          mono[s] = (v / channels).coerceIn(-32768.0, 32767.0).toInt().toShort()
          sum += mono[s].toDouble() * mono[s]
          if (++counted >= rate / 10) {
            loud.add(sqrt(sum / counted))
            sum = 0.0
            counted = 0
          }
        }
        feed(mono, mono.size, false)
      }
      decoder.releaseOutputBuffer(o, false)
      done = end
    }
    if (encoder == null) throw Exception("There is no sound in this file.")
    feed(ShortArray(0), 0, true)
    while (!drain(WAIT)) {}
    if (counted > 0) loud.add(sqrt(sum / counted))

    val peak = maxOf(1.0, loud.maxOrNull() ?: 1.0)
    val wave = (0 until bars).map { bar ->
      val from = bar * loud.size / bars
      val to = maxOf(from + 1, (bar + 1) * loud.size / bars)
      var most = 0.0
      for (i in from until minOf(to, loud.size)) most = maxOf(most, loud[i])
      (most / peak * 255).toInt()
    }
    return mapOf("sampleRate" to rate, "samples" to samples.toInt(), "wave" to wave)
  } finally {
    out.close()
    decoder?.release()
    encoder?.release()
    extractor.release()
  }
}
