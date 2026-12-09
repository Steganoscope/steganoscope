// A camera's full picture would take minutes to broadcast, and the other phone shows it no larger than
// its screen, so a photo is made smaller first, and saved as WebP. Every photo is saved anew, however
// small, which leaves behind what the camera noted in it, such as where it was taken. GIFs and WebP are
// left alone, so that they keep moving.
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { Content } from './engine.ts';
import { isPhoto } from './shared.ts';

const LONG_SIDE = 1600, QUALITY = 0.7;

export async function shrink(content: Content): Promise<Content> {
  if (!isPhoto(content.mime)) return content;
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
    return { name: content.name.replace(/(\.[^.]*)?$/, '.webp'), mime: 'image/webp', bytes: await result.bytes() };
  } finally {
    for (const file of [source, result]) if (file?.exists) file.delete();
  }
}
