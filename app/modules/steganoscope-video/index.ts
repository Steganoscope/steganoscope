// Video, for broadcasting and receiving it: the app's own small native module (iOS only). A clip is made into groups of
// 1.024 seconds, each a key frame and the frames after it, which a viewer decodes one at a time (src/lib/videogroup.ts).
import { requireOptionalNativeModule } from 'expo';

export type Encoded = {
  width: number;
  height: number;
  seconds: number;        // how long the whole clip is, whether or not all of it was made
  sps: Uint8Array;        // the two parameter sets a decoder needs
  pps: Uint8Array;
  groups: Uint8Array[][]; // for each group, its frames
};

type Video = {
  // Reads a video the phone can play and writes it again at `longSide` points on its longer side (at most), `frames` frames to
  // each group of 1.024 seconds, at about `kbps` kbit/s, up to `maxGroups` groups. The first picture is saved to `poster`
  // as a PNG. With `take` the first that many groups only are made, for a sample (a clip too long is refused all the same).
  encode(source: string, poster: string, longSide: number, frames: number, kbps: number, maxGroups: number, take?: number): Promise<Encoded>;
  // The frames of one group as pictures, each width * height * 4 bytes of BGRA, in order.
  decode(sps: Uint8Array, pps: Uint8Array, frames: Uint8Array[], width: number, height: number): Promise<Uint8Array[]>;
  // Writes the groups (frames as `encode` gave them) and the sound (for each group's second, its AAC frames in ADTS, or empty)
  // as an .mp4 at `target`, replacing a file already there, without encoding anything again. A second with no sound stays silent.
  // Refuses (rejects) what is out of bounds or not whole H.264 or ADTS data.
  mux(target: string, sps: Uint8Array, pps: Uint8Array, width: number, height: number, groups: Uint8Array[][], audio: Uint8Array[]): Promise<void>;
};

// Null where there is no such module (Android).
export default requireOptionalNativeModule<Video>('SteganoscopeVideo');
