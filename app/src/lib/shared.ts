// Reads what another app handed over. On Android, expo-sharing copies a shared file into the cache and
// returns the copy even when copying failed, so an empty or short read there is not the end: the next
// reader (the original content:// URI) is tried, and its error says why. An empty result is an error,
// never an empty broadcast. No React Native imports, so it is tested in Node (test/shared.test.ts).
export type Reader = () => Promise<Uint8Array>;

export async function readShared(size: number | null, readers: Reader[]): Promise<Uint8Array> {
  const why: string[] = [];
  for (const read of readers) {
    try {
      const bytes = await read();
      if (bytes.length > 0 && (!size || bytes.length === size)) return bytes;
      why.push(bytes.length === 0 ? 'it came through empty' : `${bytes.length} bytes came through of ${size}`);
    } catch (e) {
      why.push((e as Error).message);
    }
  }
  throw new Error(`The file could not be read: ${[...new Set(why)].join('; ') || 'nothing to read'}.`);
}

import { textual } from './detect.ts';
import { documentMime } from './documents.ts';
import { MAX_GROUPS } from './videoparcel.ts';

// What the file chooser offers.
// What the system's picture and video picker is asked for: a photo or a video, from the camera or the library. A recording stops
// at the longest clip that can be sent (0, no limit, for the library, which has its own ways of choosing a part of a video).
export function pickerOptions(take: boolean): { mediaTypes: ('images' | 'videos')[]; quality: number; videoMaxDuration: number } {
  return { mediaTypes: ['images', 'videos'], quality: 1, videoMaxDuration: take ? Math.floor((MAX_GROUPS * 1.024)) : 0 };
}

export const FILES = ['image/*', 'audio/*', 'video/*', 'text/*', 'application/json', 'application/xml', 'application/yaml', 'application/x-yaml', 'application/toml', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

// The still pictures that are saved anew before they are broadcast (lib/prepare.ts).
export const isPhoto = (mime: string) => /^image\/(jpe?g|png|heic|heif)$/.test(mime);

// What may be broadcast: pictures, sound, video, text (typed or shared, or a file of it: a page, a table, code) and documents (PDF, DOC, DOCX).
export function checkSendable(name: string, mime: string) {
  if (!/^(image|audio|video)\//.test(mime) && !textual(name, mime) && !documentMime(name, mime)) throw new Error(`${name} is not a picture, audio, video, text or document.`);
}
