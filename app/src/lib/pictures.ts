// A received picture as what there is of it so far, and the sticker made from a whole one.
import { ClipOp, ImageFormat, Skia, type SkImage } from '@shopify/react-native-skia';
import { complete, type Item } from './receive.ts';
import { join } from './segments.ts';

// An image and where it goes, in the picture's own pixels.
export type Part = { image: SkImage; x: number; y: number; width: number; height: number };
export type Picture = { width: number; height: number; parts: Part[] };

const decoded = new WeakMap<Uint8Array, SkImage | null>();
function decode(bytes: Uint8Array) {
  let image = decoded.get(bytes);
  if (image === undefined) decoded.set(bytes, (image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes))));
  return image;
}

export function picture(item: Item): Picture {
  const { width, height, strip } = item.header;
  if (strip > 0) { // in strips, each of use on its own
    const parts: Part[] = [];
    item.parts.forEach((bytes, i) => {
      const image = bytes && decode(bytes);
      if (image) parts.push({ image, x: 0, y: i * strip, width, height: Math.min(strip, height - i * strip) });
    });
    return { width, height, parts };
  }
  const image = complete(item) ? decode(item.parts.length === 1 ? item.parts[0]! : join(item.parts as Uint8Array[])) : null;
  const w = image?.width() ?? width, h = image?.height() ?? height;
  return { width: w, height: h, parts: image ? [{ image, x: 0, y: 0, width: w, height: h }] : [] };
}

// The whole picture, small, with rounded corners and a white rim, as a WebP on a clear square.
const SIDE = 512, RIM = 14, MARGIN = 6;

export function sticker(item: Item): Uint8Array {
  const { width, height, parts } = picture(item);
  const surface = Skia.Surface.Make(SIDE, SIDE);
  if (!surface || !parts.length) throw new Error('This picture cannot be made into a sticker.');
  const box = SIDE - 2 * (RIM + MARGIN), scale = Math.min(box / width, box / height);
  const w = width * scale, h = height * scale, x = (SIDE - w) / 2, y = (SIDE - h) / 2;
  const canvas = surface.getCanvas(), paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color('white'));
  canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(x - RIM, y - RIM, w + 2 * RIM, h + 2 * RIM), 44, 44), paint);
  canvas.clipRRect(Skia.RRectXY(Skia.XYWHRect(x, y, w, h), 30, 30), ClipOp.Intersect, true);
  for (const p of parts)
    canvas.drawImageRect(p.image, Skia.XYWHRect(0, 0, p.image.width(), p.image.height()),
      Skia.XYWHRect(x + p.x * scale, y + p.y * scale, p.width * scale, p.height * scale + 0.5), paint);
  surface.flush();
  return surface.makeImageSnapshot().encodeToBytes(ImageFormat.WEBP, 90);
}
