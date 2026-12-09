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

// Nothing is saved on the receiving phone, so only what it can show there may be broadcast.
export const SHOWABLE = ['image/*', 'video/*', 'audio/*', 'text/plain'];

// The still pictures that are made smaller before they are broadcast (lib/photo.ts).
export const isPhoto = (mime: string) => /^image\/(jpe?g|png|heic|heif)$/.test(mime);

export function checkShowable(name: string, mime: string) {
  if (!/^(image|video|audio)\/|^text\/plain\b/.test(mime)) throw new Error(`${name} cannot be shown on the other phone. Choose a photo, video, sound or text.`);
}
