// A camera's full picture would take minutes to broadcast, and the other phone shows it no larger than
// its screen, so a photo is made smaller first, and saved as WebP: smaller than JPEG at the same
// quality, and it keeps transparency. GIFs are left alone, so that they keep moving.
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { Content } from './engine.ts';
import { isPhoto } from './shared.ts';

const LONG_SIDE = 1600, SMALL = 400 * 1024, QUALITY = 0.7;

export async function shrink(content: Content): Promise<Content> {
  // HEIC is always converted, as not every phone can show it.
  const heic = /hei[cf]$/.test(content.mime);
  if (!isPhoto(content.mime) || (!heic && content.bytes.length <= SMALL)) return content;
  const source = new File(Paths.cache, 'to-shrink');
  let result: File | undefined;
  try {
    source.create({ overwrite: true });
    source.write(content.bytes);
    let image = await ImageManipulator.manipulate(source.uri).renderAsync();
    if (Math.max(image.width, image.height) > LONG_SIDE) {
      const side = image.width > image.height ? { width: LONG_SIDE } : { height: LONG_SIDE };
      image = await ImageManipulator.manipulate(source.uri).resize(side).renderAsync();
    }
    result = new File((await image.saveAsync({ format: SaveFormat.WEBP, compress: QUALITY })).uri);
    const bytes = await result.bytes();
    if (!heic && bytes.length >= content.bytes.length) return content;
    return { name: content.name.replace(/(\.[^.]*)?$/, '.webp'), mime: 'image/webp', bytes };
  } finally {
    for (const file of [source, result]) if (file?.exists) file.delete();
  }
}
