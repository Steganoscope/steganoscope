// Plays pieces of ADTS sound as they are queued, through one decoder and one output, so that one
// follows another without a gap.
package app.steganoscope.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaFormat
import android.os.Build
import java.nio.ByteBuffer
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class Player {
  private class Piece(val tag: Int, val data: ByteArray)
  // Where a piece lies in what has been written to the output, in sample frames.
  private class Span(val tag: Int, val start: Long) {
    var end = start
    var open = true // still being decoded
  }

  private val queue = LinkedBlockingQueue<Piece>()
  private val spans = ArrayList<Span>()
  private var written = 0L
  private var track: AudioTrack? = null
  private var codec: MediaCodec? = null
  private var sampleBytes = 2
  @Volatile private var closed = false
  @Volatile private var muted = false
  @Volatile private var paused = false

  private val thread = Thread {
    try {
      while (!closed) {
        val piece = synchronized(spans) {
          queue.poll()?.also { spans.add(Span(it.tag, written)) }
        }
        if (piece == null) {
          Thread.sleep(10)
          continue
        }
        decode(piece.data)
        synchronized(spans) { spans.lastOrNull()?.open = false }
      }
    } catch (e: Exception) {
      android.util.Log.w("SteganoscopeAudio", "playback failed", e)
    } finally {
      codec?.release()
      track?.release()
      track = null
    }
  }.also { it.start() }

  fun play(data: ByteArray, tag: Int) { queue.put(Piece(tag, data)) }

  fun setMuted(value: Boolean) {
    muted = value
    synchronized(spans) { track?.setVolume(if (value) 0f else 1f) }
  }

  fun setPaused(value: Boolean) {
    paused = value
    synchronized(spans) { if (value) track?.pause() else track?.play() }
  }

  fun status(): Map<String, Int> = synchronized(spans) {
    val out = track
    val head = (out?.playbackHeadPosition ?: 0).toLong() and 0xffffffffL
    while (spans.isNotEmpty() && !spans[0].open && spans[0].end <= head) spans.removeAt(0)
    val first = spans.firstOrNull()
    val tag = first?.tag ?: queue.peek()?.tag ?: -1
    val ms = if (first == null || out == null) 0 else (maxOf(0L, head - first.start) * 1000 / out.sampleRate).toInt()
    mapOf("tag" to tag, "ms" to ms, "ahead" to maxOf(0, spans.size + queue.size - 1))
  }

  fun close() {
    closed = true
    thread.join(500)
  }

  private fun decode(data: ByteArray) {
    val list = frames(data)
    if (list.isEmpty()) return
    val decoder = codec ?: MediaCodec.createDecoderByType(MediaFormat.MIMETYPE_AUDIO_AAC).also {
      val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, list[0].rate, list[0].channels)
      format.setByteBuffer("csd-0", ByteBuffer.wrap(list[0].config))
      it.configure(format, null, null, 0)
      it.start()
      codec = it
    }
    var next = 0
    while (next < list.size && !closed) {
      val i = decoder.dequeueInputBuffer(10_000)
      if (i >= 0) {
        val frame = list[next++]
        decoder.getInputBuffer(i)!!.apply { clear(); put(data, frame.offset, frame.length) }
        decoder.queueInputBuffer(i, 0, frame.length, 0, 0)
      }
      drain(decoder, 0)
    }
    drain(decoder, 10_000)
  }

  private fun drain(decoder: MediaCodec, wait: Long) {
    val info = MediaCodec.BufferInfo()
    while (!closed) {
      val i = decoder.dequeueOutputBuffer(info, wait)
      if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) continue
      if (i < 0) return
      write(decoder.getOutputFormat(i), decoder.getOutputBuffer(i)!!, info.size)
      decoder.releaseOutputBuffer(i, false)
    }
  }

  private fun output(format: MediaFormat): AudioTrack {
    track?.let { return it }
    val rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    val channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    val mask = if (channels == 2) AudioFormat.CHANNEL_OUT_STEREO else AudioFormat.CHANNEL_OUT_MONO
    sampleBytes = 2 * channels
    val size = AudioTrack.getMinBufferSize(rate, mask, AudioFormat.ENCODING_PCM_16BIT) * 2
    val out = AudioTrack.Builder()
      .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
      .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setChannelMask(mask).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
      .setBufferSizeInBytes(size)
      .setTransferMode(AudioTrack.MODE_STREAM)
      .build()
    // Plays whatever it has, however little: otherwise the end of a piece can wait for the next.
    if (Build.VERSION.SDK_INT >= 31) out.setStartThresholdInFrames(1)
    out.setVolume(if (muted) 0f else 1f)
    if (!paused) out.play()
    synchronized(spans) { track = out }
    return out
  }

  private fun write(format: MediaFormat, buffer: ByteBuffer, size: Int) {
    val out = output(format)
    var left = size
    while (left > 0 && !closed) {
      val n = out.write(buffer, left, AudioTrack.WRITE_NON_BLOCKING)
      if (n < 0) return
      if (n == 0) TimeUnit.MILLISECONDS.sleep(10)
      left -= n
      synchronized(spans) {
        written += n / sampleBytes
        spans.lastOrNull()?.end = written
      }
    }
  }
}
