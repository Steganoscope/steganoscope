// A received picture as what there is of it so far, and the sticker made from a whole one.
import { BlurStyle, ClipOp, ImageFormat, Skia, type SkImage } from '@shopify/react-native-skia';
import { drawing } from './layers.ts';
import { complete, type Item } from './receive.ts';
import { join } from './segments.ts';

// An image and where it goes, in the picture's own pixels. `born` is when it came, for fading it in; `layer` is the rung
// it is from ('preview' for the header's).
export type Part = { image: SkImage; x: number; y: number; width: number; height: number; layer?: 'preview' | number; born?: number };
export type Picture = { width: number; height: number; parts: Part[] };

const decoded = new WeakMap<Uint8Array, SkImage | null>(), seen = new WeakMap<Uint8Array, number>();
// When a piece was first drawn.
const born = (bytes: Uint8Array) => { let t = seen.get(bytes); if (t === undefined) seen.set(bytes, (t = Date.now())); return t; };
export function decode(bytes: Uint8Array) {
  let image = decoded.get(bytes);
  if (image === undefined) decoded.set(bytes, (image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes))));
  return image;
}

export function picture(item: Item): Picture {
  const { width, height } = item.header;
  const drawn = drawing(item);
  if (drawn.length) { // in rungs: the preview, then the tiles that are here, each over the ones below
    const parts: Part[] = [];
    for (const d of drawn) {
      const bytes = d.layer === 'preview' ? item.header.content : item.parts[d.index];
      const image = bytes && decode(bytes);
      if (image) parts.push({ image, x: d.x, y: d.y, width: d.width, height: d.height, layer: d.layer, born: born(bytes) });
    }
    return { width, height, parts };
  }
  const image = complete(item) ? decode(item.parts.length === 1 ? item.parts[0]! : join(item.parts as Uint8Array[])) : null;
  const w = image?.width() ?? width, h = image?.height() ?? height;
  return { width: w, height: h, parts: image ? [{ image, x: 0, y: 0, width: w, height: h }] : [] };
}

// The whole picture, small, with rounded corners and a soft shadow, as a PNG on a clear background.
const LONG = 512, PAD = 28, RADIUS = 30;

export function sticker(item: Item): Uint8Array {
  const { width, height, parts } = picture(item);
  if (!parts.length) throw new Error('This picture cannot be made into a sticker.');
  const scale = LONG / Math.max(width, height), w = Math.round(width * scale), h = Math.round(height * scale);
  const surface = Skia.Surface.Make(w + 2 * PAD, h + 2 * PAD);
  if (!surface) throw new Error('This picture cannot be made into a sticker.');
  const canvas = surface.getCanvas(), paint = Skia.Paint();
  paint.setAntiAlias(true);
  const shape = Skia.RRectXY(Skia.XYWHRect(PAD, PAD, w, h), RADIUS, RADIUS);
  const shadow = Skia.Paint(); // the same shape, black, blurred and a little lower
  shadow.setAntiAlias(true);
  shadow.setColor(Skia.Color('rgba(0, 0, 0, 0.45)'));
  shadow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 7, true));
  canvas.save();
  canvas.translate(0, 5);
  canvas.drawRRect(shape, shadow);
  canvas.restore();
  canvas.clipRRect(shape, ClipOp.Intersect, true);
  for (const p of parts)
    canvas.drawImageRect(p.image, Skia.XYWHRect(0, 0, p.image.width(), p.image.height()),
      Skia.XYWHRect(PAD + p.x * scale, PAD + p.y * scale, p.width * scale, p.height * scale + 0.5), paint);
  surface.flush();
  return surface.makeImageSnapshot().encodeToBytes(ImageFormat.PNG);
}
