// Makes what was picked, shared, typed or recorded ready to broadcast.
//
// A camera's full picture would take minutes to send, and the other phone shows it no larger than its
// screen, so a photo is made smaller first, and saved as WebP in strips that appear one by one. Saving
// it anew also leaves behind what the camera noted in it, such as where it was taken. Pictures that
// move are left alone. Sound is saved anew too, small enough to arrive faster than it plays.
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import audio from '../../modules/steganoscope-audio';
import type { Content, Parcel } from './engine.ts';
import { chunks, isMovingWebp, soundPieces, stripHeight, textParcel } from './segments.ts';
import { isPhoto } from './shared.ts';

const LONG_SIDE = 1600, QUALITY = 0.7, STRIP_BYTES = 60000, SMALL = 6000, BARS = 48;

const renamed = (name: string, ext: string) => name.replace(/(\.[^.]*)?$/, ext);
const none = new Uint8Array(0);
const plain = (c: Content, segments: Uint8Array[]): Parcel => ({ name: c.name, mime: c.mime, width: 0, height: 0, strip: 0, wave: none, segments });

// Runs `work` with a scratch folder that is gone afterwards.
async function scratch<T>(work: (file: (name: string) => File, drop: File[]) => Promise<T>): Promise<T> {
  const drop: File[] = [];
  try {
    return await work(name => { const f = new File(Paths.cache, name); drop.push(f); return f; }, drop);
  } finally {
    for (const f of drop) if (f.exists) f.delete();
  }
}

const picture = (content: Content) => scratch(async (file, drop) => {
  const source = file('to-shrink');
  source.create({ overwrite: true });
  source.write(content.bytes);
  let image = await ImageManipulator.manipulate(source.uri).renderAsync();
  if (Math.max(image.width, image.height) > LONG_SIDE) {
    const side = image.width > image.height ? { width: LONG_SIDE } : { height: LONG_SIDE };
    image = await ImageManipulator.manipulate(source.uri).resize(side).renderAsync();
  }
  const save = async (ref: typeof image) => {
    const saved = new File((await ref.saveAsync({ format: SaveFormat.WEBP, compress: QUALITY })).uri);
    drop.push(saved);
    return saved.bytes();
  };
  const { width, height } = image, name = renamed(content.name, '.webp'), whole = await save(image);
  const made = { name, mime: 'image/webp', width, height, wave: none };
  if (whole.length <= SMALL) return { ...made, strip: 0, segments: [whole] };
  for (let strip = stripHeight(height); ; strip = Math.ceil(strip / 2)) {
    const segments: Uint8Array[] = [];
    for (let y = 0; y < height; y += strip) {
      const part = await ImageManipulator.manipulate(image).crop({ originX: 0, originY: y, width, height: Math.min(strip, height - y) }).renderAsync();
      segments.push(await save(part));
    }
    if (strip <= 16 || segments.every(s => s.length <= STRIP_BYTES)) return { ...made, strip, segments };
  }
});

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
  if (isPhoto(mime) || (mime === 'image/webp' && !isMovingWebp(bytes))) return picture(content);
  return plain(content, chunks(bytes));
}
