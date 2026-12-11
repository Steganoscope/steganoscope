// Keeps what the greeting sent and heard as WAV files in Documents (sent-0.wav to sent-11.wav, heard-0.wav to heard-2.wav), for reading over the
// cable in builds made for measuring (STEGANOSCOPE_STATS=1). The files are used in turn, so a long run does not fill the phone.
import { File, Paths } from 'expo-file-system';
import { wavOf } from './wav.ts';

export function keepHeard(what: 'sent' | 'heard', slot: number, pcm: Uint8Array, rate: number) {
  const f = new File(Paths.document, `${what}-${slot}.wav`);
  f.create({ overwrite: true });
  f.write(wavOf(pcm, rate));
}
