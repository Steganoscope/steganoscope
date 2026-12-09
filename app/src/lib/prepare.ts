// Makes what was picked, shared, typed or recorded ready to broadcast.
//
// A camera's full picture would take minutes to send, and the other phone shows it no larger than its
// screen, so a photo is made smaller first, and saved as WebP in strips that appear one by one. Saving
// it anew also leaves behind what the camera noted in it, such as where it was taken. Pictures that
// move are left alone. Sound is saved anew too, small enough to arrive faster than it plays.
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia';
import audio from '../../modules/steganoscope-audio';
import { busiest } from './detail.ts';
import type { Content, Parcel } from './engine.ts';
import { chunks, isMovingWebp, soundPieces, stripHeight, textParcel } from './segments.ts';
import { isPhoto } from './shared.ts';

const LONG_SIDE = 1600, QUALITY = 0.7, STRIP_BYTES = 60000, SMALL = 6000, BARS = 48;

const renamed = (name: string, ext: string) => name.replace(/(\.[^.]*)?$/, ext);
const none = new Uint8Array(0);
const plain = (c: Content, segments: Uint8Array[]): Parcel => ({ name: c.name, mime: c.mime, width: 0, height: 0, strip: 0, wave: none, segments });

// Runs `work` with scratch files that are gone afterwards. Each run has its own names, so that one that is
// still working does not lose its files to another that has finished.
let runs = 0;
async function scratch<T>(work: (file: (name: string) => File, drop: File[]) => Promise<T>): Promise<T> {
  const drop: File[] = [], run = `${Date.now()}-${++runs}-`;
  try {
    return await work(name => { const f = new File(Paths.cache, run + name); drop.push(f); return f; }, drop);
  } finally {
    for (const f of drop) if (f.exists) f.delete();
  }
}

// What a photo is made into: a long side, and the WebP quality. The middle one was the only choice
// before there were three; the first is quicker and softer, the last slower and sharper.
const LEVELS = [{ side: 1200, quality: 0.5 }, { side: LONG_SIDE, quality: QUALITY }, { side: LONG_SIDE, quality: 0.85 }];

// The share of the long side that the zoomed detail of a picture covers.
const ZOOM = 0.14;

// Where in a saved picture the detail is taken from, as shares of its width and height: its busiest square,
// found on a smaller copy. The middle if it cannot be read.
async function spot(bytes: Uint8Array) {
  const middle = { x: 0.5, y: 0.5 };
  try {
    const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes));
    if (!image) return middle;
    const scale = Math.min(1, 640 / Math.max(image.width(), image.height())), w = Math.max(1, Math.round(image.width() * scale)), h = Math.max(1, Math.round(image.height() * scale));
    const surface = Skia.Surface.Make(w, h);
    if (!surface) return middle;
    surface.getCanvas().drawImageRect(image, Skia.XYWHRect(0, 0, image.width(), image.height()), Skia.XYWHRect(0, 0, w, h), Skia.Paint());
    const rgba = surface.makeImageSnapshot().readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
    if (!rgba) return middle;
    const luma = new Uint8Array(w * h);
    for (let i = 0; i < luma.length; i++) luma[i] = (rgba[4 * i] * 3 + rgba[4 * i + 1] * 6 + rgba[4 * i + 2]) / 10;
    return busiest(luma, w, h, Math.round(Math.max(w, h) * ZOOM));
  } catch {
    return middle;
  }
}

// What a photo looks like at each of `levels`, found quickly: the size of the whole picture saved at each (the
// strips add little), a picture of the middle one to look at and, if asked, the same detail of each, as it
// arrives, to compare their sharpness. `make(i)` then cuts the one chosen into the strips that are sent, which
// is the slow part, so it is done for that one only.
export type Look = { sizes: number[]; preview: Uint8Array; zooms: Uint8Array[]; make: (i: number) => Promise<Parcel> };

export const preparePhoto = (content: Content, levels = [0, 1, 2], zoom = true): Promise<Look> => scratch(async (file, drop) => {
  const source = file('to-shrink');
  source.create({ overwrite: true });
  source.write(content.bytes);
  const refs: Awaited<ReturnType<ReturnType<typeof ImageManipulator.manipulate>['renderAsync']>>[] = [], wholes: Uint8Array<ArrayBuffer>[] = [], saved: File[] = [], zooms: Uint8Array[] = [];
  let preview = none;
  for (const level of levels) {
    const { side, quality } = LEVELS[level];
    let image = await ImageManipulator.manipulate(source.uri).renderAsync();
    if (Math.max(image.width, image.height) > side) {
      image = await ImageManipulator.manipulate(source.uri).resize(image.width > image.height ? { width: side } : { height: side }).renderAsync();
    }
    const wholeFile = await keep(drop, image, SaveFormat.WEBP, quality), whole = await wholeFile.bytes();
    refs.push(image); wholes.push(whole); saved.push(wholeFile);
    if (level === 1) preview = whole;
  }
  if (!preview.length) preview = wholes[0];
  if (zoom) { // the same detail of each, cut from what was saved, so that it shows what saving did to it
    const at = await spot(preview);
    for (const file of saved) {
      const decoded = await ImageManipulator.manipulate(file.uri).renderAsync();
      const side = Math.round(Math.max(decoded.width, decoded.height) * ZOOM);
      const originX = Math.max(0, Math.min(decoded.width - side, Math.round(at.x * decoded.width - side / 2)));
      const originY = Math.max(0, Math.min(decoded.height - side, Math.round(at.y * decoded.height - side / 2)));
      const detail = await ImageManipulator.manipulate(decoded).crop({ originX, originY, width: side, height: side }).renderAsync();
      zooms.push(await (await keep(drop, detail, SaveFormat.PNG)).bytes());
    }
  }
  const make = (i: number) => scratch(async (_, drop) => {
    const image = refs[i], whole = wholes[i], { quality } = LEVELS[levels[i]];
    const { width, height } = image, head = { name: renamed(content.name, '.webp'), mime: 'image/webp', width, height, wave: none };
    if (whole.length <= SMALL) return { ...head, strip: 0, segments: [whole] };
    for (let strip = stripHeight(height); ; strip = Math.ceil(strip / 2)) {
      const segments: Uint8Array[] = [];
      for (let y = 0; y < height; y += strip) {
        const part = await ImageManipulator.manipulate(image).crop({ originX: 0, originY: y, width, height: Math.min(strip, height - y) }).renderAsync();
        segments.push(await (await keep(drop, part, SaveFormat.WEBP, quality)).bytes());
      }
      if (strip <= 16 || segments.every(s => s.length <= STRIP_BYTES)) return { ...head, strip, segments };
    }
  });
  return { sizes: wholes.map(w => w.length), preview, zooms, make };
});

// Saves a picture in `format` into a file that is deleted with the others of `drop`.
async function keep(drop: File[], ref: { saveAsync(o: { format: SaveFormat; compress?: number }): Promise<{ uri: string }> }, format: SaveFormat, compress = 1) {
  const saved = new File((await ref.saveAsync({ format, compress })).uri);
  drop.push(saved);
  return saved;
}

export const isStill = (mime: string, bytes: Uint8Array) => isPhoto(mime) || (mime === 'image/webp' && !isMovingWebp(bytes));

const sound = (content: Content) => scratch(async file => {
  const source = file('to-shrink'), target = file('shrunk.aac');
  source.create({ overwrite: true });
  source.write(content.bytes);
  const { wave } = await audio.shrink(source.uri, target.uri, BARS);
  const { pieces, pieceMs, ms } = soundPieces(await target.bytes());
  return { name: renamed(content.name, '.aac'), mime: 'audio/aac', width: ms, height: pieceMs, strip: 0, wave: Uint8Array.from(wave), segments: pieces };
});

export async function prepare(content: Content): Promise<Parcel> {
  const { mime, bytes } = content;
  if (mime.startsWith('text/')) {
    // For a long text, `strip` is the lines in each piece and `height` the lines in all.
    const { segments, lines, per } = textParcel(new TextDecoder().decode(bytes));
    return { ...plain(content, segments), height: lines, strip: per };
  }
  if (mime.startsWith('audio/')) return sound(content);
  if (isStill(mime, bytes)) return (await preparePhoto(content, [1], false)).make(0);
  return plain(content, chunks(bytes));
}
