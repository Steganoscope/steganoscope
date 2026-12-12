// Makes what was picked, shared, typed or recorded ready to broadcast.
//
// A camera's full picture would take minutes to send, and the other phone shows it no larger than its
// screen, so a photo is made smaller first, and saved as WebP in rungs of growing size, each cut into tiles that sharpen
// it as they arrive (lib/ladder.ts). Saving it anew also leaves behind what the camera noted in it, such as where it was taken. Pictures that
// move are left alone. Sound is saved anew too, small enough to arrive faster than it plays.
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, type ImageRef, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia';
import audio from '../../modules/steganoscope-audio';
import pages from '../../modules/steganoscope-pages';
import video from '../../modules/steganoscope-video';
import { busiest } from './detail.ts';
import { documentParcel, isDocument, looksLikePdf, PAGE_SIDE, PDF, PREVIEW_PAGES } from './documents.ts';
import type { Content, Parcel } from './engine.ts';
import { levelsOf, plan, PREVIEW_BYTES, PREVIEW_SIDES, schedule } from './ladder.ts';
import { alignPieces, chunks, firstLines, isMovingWebp, soundPieces, TEXT_WHOLE, textPieces } from './segments.ts';
import { isPhoto } from './shared.ts';
import { extrapolate, sampleItem, soundShare, SOUND_LEVELS, SOUND_START, VIDEO_LEVELS, VIDEO_START } from './qualities.ts';
import type { Item } from './receive.ts';
import { levelsOfKbps, MIN_PIECES, SAMPLE_RATE, soundSchedule } from './soundrungs.ts';
import { asEncoded, clipSound, MAX_GROUPS, videoParcel } from './videoparcel.ts';
import { SendLog } from './sendlog.ts';

const LONG_SIDE = 1600, QUALITY = 0.7, SMALL = 6000, BARS = 48, SMALL_RUNG_QUALITY = 0.6, PREVIEW_QUALITY = 0.4;

const renamed = (name: string, ext: string) => name.replace(/(\.[^.]*)?$/, ext);
const none = new Uint8Array(0);
const plain = (c: Content, segments: Uint8Array[]): Parcel => ({ name: c.name, mime: c.mime, width: 0, height: 0, levels: '', wave: none, preview: none, segments, order: [] });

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
// tiles add little), a picture of the middle one to look at and, if asked, the same detail of each, as it
// arrives, to compare their sharpness. `make(i)` then makes the rungs and cuts them into the tiles that are sent, which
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
    if (whole.length <= SMALL) return { ...head, levels: '', preview: none, order: [], segments: [whole] };
    const rungs = plan(width, height), segments: Uint8Array[] = [];
    for (const [r, rung] of rungs.entries()) {
      const top = r === rungs.length - 1, q = top ? quality : Math.min(quality, SMALL_RUNG_QUALITY);
      const small = top ? image : await ImageManipulator.manipulate(image).resize({ width: rung.width, height: rung.height }).renderAsync();
      for (let y = 0; y < rung.height; y += rung.tile)
        for (let x = 0; x < rung.width; x += rung.tile) {
          const part = await ImageManipulator.manipulate(small).crop({ originX: x, originY: y, width: Math.min(rung.tile, rung.width - x), height: Math.min(rung.tile, rung.height - y) }).renderAsync();
          segments.push(await (await keep(drop, part, SaveFormat.WEBP, q)).bytes());
        }
    }
    const preview = await headerPreview(drop, image);
    return { ...head, levels: levelsOf(rungs), preview, segments, order: schedule(rungs, segments.map(t => t.length)) };
  });
  return { sizes: wholes.map(w => w.length), preview, zooms, make };
});

// The smallest picture that fits the header: the largest of the sizes that comes within PREVIEW_BYTES.
async function headerPreview(drop: File[], image: ImageRef) {
  const { width, height } = image;
  let preview = none;
  for (const side of PREVIEW_SIDES) {
    const long = Math.max(width, height), w = Math.max(1, Math.round((width * side) / long)), h = Math.max(1, Math.round((height * side) / long));
    const little = await ImageManipulator.manipulate(image).resize({ width: w, height: h }).renderAsync();
    preview = await (await keep(drop, little, SaveFormat.WEBP, PREVIEW_QUALITY)).bytes();
    if (preview.length <= PREVIEW_BYTES) break;
  }
  return preview;
}

// Saves a picture in `format` into a file that is deleted with the others of `drop`.
async function keep(drop: File[], ref: { saveAsync(o: { format: SaveFormat; compress?: number }): Promise<{ uri: string }> }, format: SaveFormat, compress = 1) {
  const saved = new File((await ref.saveAsync({ format, compress })).uri);
  drop.push(saved);
  return saved;
}

export const isStill = (mime: string, bytes: Uint8Array) => isPhoto(mime) || (mime === 'image/webp' && !isMovingWebp(bytes));

// Sound is encoded again for each rung (src/lib/soundrungs.ts) where the phone can: the lowest first, each at the rate
// the encoder takes it at and cut at the same times as the others. A clip of too few pieces, and Android, make one rung.
// `level` is one of SOUND_LEVELS: which rungs are made, the last being the best the sound gets.
// With `sample`, only the first SAMPLE_SECONDS of it are made, and `sample.told` is given how long the whole is.
type Sampling = { told: (info: { total: number; poster?: Uint8Array; wave?: number[] }) => void };
export const SAMPLE_SECONDS = 3;
const sound = (content: Content, level = SOUND_START, sample?: Sampling) => scratch(async file => {
  const source = file('to-shrink'), target = file('shrunk.aac');
  source.create({ overwrite: true });
  source.write(content.bytes);
  const rates = SOUND_LEVELS[level], name = renamed(content.name, '.aac'), top = rates[rates.length - 1];
  if (Platform.OS !== 'ios') {
    const { wave } = await audio.shrink(source.uri, target.uri, BARS, top, 0);
    const { pieces, pieceMs, ms } = soundPieces(await target.bytes());
    return { name, mime: 'audio/aac', width: ms, height: pieceMs, levels: '', wave: Uint8Array.from(wave), preview: none, segments: pieces, order: [] };
  }
  const encode = async (kbps: number) => {
    const shrunk = await audio.shrink(source.uri, target.uri, BARS, kbps, SAMPLE_RATE[kbps], sample ? SAMPLE_SECONDS : undefined);
    if (sample && shrunk.total) sample.told({ total: shrunk.total });
    return { cut: soundPieces(await target.bytes(), true), wave: shrunk.wave };
  };
  const best = await encode(top), one = best.cut.pieces.length < MIN_PIECES;  // the top first: a short clip does not need the others
  const made: { pieces: Uint8Array[] }[] = [];
  if (!one) for (const kbps of rates.slice(0, -1)) made.push((await encode(kbps)).cut);
  made.push(best.cut);
  const rungs = alignPieces(made.map(m => m.pieces)), { pieceMs, ms } = best.cut, wave = best.wave;
  return {
    name, mime: 'audio/aac', width: ms, height: pieceMs, levels: one ? '' : levelsOfKbps(rates), wave: Uint8Array.from(wave), preview: none,
    segments: rungs.flat(), order: one ? [] : soundSchedule(rungs[0].length, rungs.length),
  };
});

// A clip is made small again by the phone's own encoder (modules/steganoscope-video) into groups of 1.024 seconds, each sent with
// that second of sound at the plainest rung, and its first picture goes in the header. Only an iPhone can do this for now.
// `level` is one of VIDEO_LEVELS: the picture size and rate, and the rate of the sound sent with it.
const clip = (content: Content, level = VIDEO_START, sample?: Sampling) => scratch(async (file, drop) => {
  const { side, frames, kbps, sound: rate } = VIDEO_LEVELS[level];
  if (!video || Platform.OS !== 'ios') throw new Error('Video can be broadcast from an iPhone only, for now.');
  const source = file(content.mime === 'video/quicktime' ? 'to-shrink.mov' : 'to-shrink.mp4'), poster = file('poster.png'), target = file('shrunk.aac');
  source.create({ overwrite: true });
  source.write(content.bytes);
  const encoded = asEncoded(await video.encode(source.uri, poster.uri, side, frames, kbps, MAX_GROUPS, sample ? SAMPLE_GROUPS : undefined));
  if (sample) sample.told({ total: encoded.seconds, poster: await poster.bytes() });
  // A clip with no sound, or whose sound cannot be read, is sent without; the send log says why.
  let wave = none;
  const pieces = await clipSound(async () => {
    const shrunk = await audio.shrink(source.uri, target.uri, BARS, rate, SAMPLE_RATE[rate], sample ? SAMPLE_SECONDS + 1 : undefined);
    sample?.told({ total: 0, wave: shrunk.wave });
    wave = Uint8Array.from(shrunk.wave);
    return soundPieces(await target.bytes(), true).pieces;
  }, reason => SendLog.note('nosound', reason));
  const still = await ImageManipulator.manipulate(poster.uri).renderAsync();
  return videoParcel(content.name, encoded, pieces, await headerPreview(drop, still), wave);
});

// A text that fits the header goes whole in it. A longer one goes in pieces, and the header says how long it is all in
// all (`text:` and the bytes, for the gaps of a receiver that has not all of it) and carries its first lines.
const PREVIEW_TEXT = 800;
function text(c: Content): Parcel {
  const whole = new TextDecoder().decode(c.bytes), pieces = textPieces(whole);
  if (pieces.length < 2 || c.bytes.length <= TEXT_WHOLE) return plain(c, pieces);
  return { ...plain(c, pieces), levels: `text:${c.bytes.length}`, preview: new TextEncoder().encode(firstLines(whole, PREVIEW_TEXT)) };
}

// The first seconds of sound or video made at `level`, to be tried before it is chosen, with how long the whole is and, for a clip, its
// first picture at the size of the level.
const SAMPLE_GROUPS = 3;
export async function prepareSample(content: Content, level: number): Promise<{ parcel: Parcel; total: number; poster?: Uint8Array; wave?: number[] }> {
  let total = 0, poster: Uint8Array | undefined, wave: number[] | undefined;
  const sampling: Sampling = { told: info => { total = info.total || total; poster = info.poster ?? poster; wave = info.wave ?? wave; } };
  const parcel = content.mime.startsWith('audio/') ? await sound(content, level, sampling) : await clip(content, level, sampling);
  return { parcel, total, poster, wave };
}

// What a sound or clip is offered as, before it is broadcast: a sample at each level, played as the sound or clip it is (as a whole
// item), its picture at the size of the level for a clip, how large the whole would be, and `make` for the level chosen. A size of 0
// means the length was not told, and there is nothing to choose by.
export type Looks = { sizes: number[]; items: Item[]; posters: (Uint8Array | undefined)[]; make: (i: number) => Promise<Parcel> };
export async function prepareLooks(content: Content): Promise<Looks> {
  const isSound = content.mime.startsWith('audio/'), stamp = `${Date.now()}-${++runs}`;
  const sizes: number[] = [], items: Item[] = [], posters: (Uint8Array | undefined)[] = [];
  for (let level = 0; level < 3; level++) {
    const { parcel, total, poster, wave } = await prepareSample(content, level);
    const bytes = parcel.segments.reduce((n, seg) => n + seg.length, 0);
    const seconds = isSound ? parcel.width / 1000 : parcel.segments.length * 1.024;
    const rungs = SOUND_LEVELS[level];
    sizes.push(Math.round(extrapolate(bytes, seconds, total) * (isSound ? soundShare(rungs, total) : 1)));
    items.push(sampleItem({ ...parcel, wave: parcel.wave.length || !wave ? parcel.wave : Uint8Array.from(wave) }, `sample-${stamp}-${level}`));
    posters.push(poster);
  }
  return { sizes, items, posters, make: level => (isSound ? sound(content, level) : clip(content, level)) };
}

// A document is sent as the file it is. Where the phone can draw a PDF, small pictures of its first pages go before it (lib/documents.ts), for
// the receiver to show while the file arrives. If they cannot be made, the file is sent without them.
const PAGE_QUALITY = 0.5;
const document = (content: Content) => scratch(async (file, drop) => {
  const { name, mime, bytes } = content;
  let pictures: Uint8Array[] = [], count = 0;
  if (mime === PDF && pages && Platform.OS === 'ios' && looksLikePdf(bytes)) {
    try {
      const source = file('document.pdf');
      source.create({ overwrite: true });
      source.write(bytes);
      count = await pages.count(source.uri);
      for (let i = 0; i < Math.min(count, PREVIEW_PAGES); i++) {
        const png = file(`page${i}.png`);
        await pages.render(source.uri, i, PAGE_SIDE, png.uri);
        pictures.push(await (await keep(drop, await ImageManipulator.manipulate(png.uri).renderAsync(), SaveFormat.WEBP, PAGE_QUALITY)).bytes());
      }
    } catch {
      pictures = [];
    }
  }
  return documentParcel(name, mime, bytes, pictures, count);
});

export async function prepare(content: Content): Promise<Parcel> {
  const { mime, bytes } = content;
  if (isDocument(mime)) return document(content);
  if (mime.startsWith('text/')) return text(content);
  if (mime.startsWith('audio/')) return sound(content);
  if (mime.startsWith('video/')) return clip(content);
  if (isStill(mime, bytes)) return (await preparePhoto(content, [1], false)).make(0);
  return plain(content, chunks(bytes));
}
