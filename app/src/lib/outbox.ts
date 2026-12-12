// Hands what was picked, shared, typed or recorded to the broadcast screen.
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import { Alert, Platform } from 'react-native';
import { kb } from '../components/ui.tsx';
import { typeOf } from './detect.ts';
import { engine, type Content, type Parcel } from './engine.ts';
import { offer } from './levels.ts';
import { ScanLog } from './scanlog.ts';
import { SendLog } from './sendlog.ts';
import { isStill, prepare, prepareLooks, preparePhoto } from './prepare.ts';
import type { Item } from './receive.ts';
import { SOUND_START, VIDEO_START } from './qualities.ts';
import { after } from './route.ts';
import { checkSendable } from './shared.ts';

let next: Parcel | null = null;
// A photo seen in several sizes, waiting for one to be chosen (app/choose.tsx), with a picture of it and a
// detail of each. `make` cuts the size chosen into what is sent.
// Sound and video are offered the same way, in three levels: `items` are samples to play, one for each size offered, and `posters` the
// first picture of a clip at each size (the picture of the sound or clip itself is the sample).
type Offer = {
  sizes: number[]; levels: number[]; start: number; preview: string; zooms: string[]; make: (i: number) => Promise<Parcel>;
  kind: 'photo' | 'sound' | 'video'; items: Item[]; posters: (string | undefined)[];
};
let offered: Offer | null = null;
let shown: File[] = [];
let busy = false;
const watchers = new Set<(busy: boolean) => void>();

// Whether something is being made ready, which takes a while for a long song.
export function watchPreparing(watch: (busy: boolean) => void) {
  watch(busy);
  watchers.add(watch);
  return () => { watchers.delete(watch); };
}
const preparing = (value: boolean) => { busy = value; for (const w of watchers) w(value); };

// How long something made the user wait, for both logs.
const waited = (what: string, began: number) => { ScanLog.note(what, Date.now() - began); SendLog.note(what, Date.now() - began); };
const made = (p: Parcel) => SendLog.note('ready', sizeOf(p), p.segments.length, p.mime);

// What is being prepared is the latest thing asked for: a newer one replaces it, and the older one, which cannot be
// stopped half way, is dropped when it finishes, without a word.
let latest = 0;

// A source file larger than this is not read at all: it has to fit in memory, with the copies made of it on the way.
const SOURCE = 100 * 1024 * 1024;

const checkSize = (name: string, size: number) => {
  if (size > SOURCE) throw new Error(`${name} is ${kb(size)}; up to ${kb(SOURCE)} can be read.`);
};

const sizeOf = (p: Parcel) => p.segments.reduce((n, s) => n + s.length, 0);

// `fresh`: it comes from outside the app, and starts over whatever screens are open.
export async function send(content: Content, fresh = false) {
  checkSendable(content.name, content.mime);
  content = { ...content, mime: typeOf(content.name, content.mime, content.bytes) };
  const mine = ++latest;
  preparing(true);
  let choosing = false, kind = 'prepare';
  const began = Date.now();
  try {
    if (isStill(content.mime, content.bytes)) {
      // A photo is seen in three sizes, and the one to send is chosen unless they hardly differ.
      kind = 'look';
      const look = await preparePhoto(content);
      if (mine !== latest) return;
      const { keep, start } = offer(look.sizes);
      if (keep.length < 2) {
        const ready = await look.make(keep[0] ?? 0);
        if (mine !== latest) return;
        next = ready;
        made(ready);
      } else {
        discard();
        const stamp = Date.now(); // a new name each time, so that no old picture is shown
        const write = (name: string, bytes: Uint8Array) => {
          const f = new File(Paths.cache, `${stamp}-${name}`);
          f.create({ overwrite: true });
          f.write(bytes);
          shown.push(f);
          return f.uri;
        };
        offered = { sizes: keep.map(i => look.sizes[i]), levels: keep, start, preview: write('preview.webp', look.preview), zooms: keep.map(i => write(`detail${i}.png`, look.zooms[i])), make: i => look.make(keep[i]), kind: 'photo', items: [], posters: [] };
        SendLog.note('sizes', keep.map(i => look.sizes[i]).join(' '), start);
        choosing = true;
      }
    } else if (Platform.OS === 'ios' && (content.mime.startsWith('audio/') || content.mime.startsWith('video/'))) {
      // Sound and video are heard and seen in three levels, chosen unless the length of the whole could not be told or they hardly differ.
      kind = 'look';
      const isSound = content.mime.startsWith('audio/'), middle = isSound ? SOUND_START : VIDEO_START;
      const looks = await prepareLooks(content);
      if (mine !== latest) return;
      const told = looks.sizes.every(n => n > 0), { keep, start } = told ? offer(looks.sizes) : { keep: [middle], start: 0 };
      if (keep.length < 2) {
        const ready = await looks.make(keep[0] ?? middle);
        if (mine !== latest) return;
        checkSize(ready.name, sizeOf(ready));
        next = ready;
        made(ready);
      } else {
        discard();
        const stamp = Date.now();
        const write = (name: string, bytes: Uint8Array) => {
          const f = new File(Paths.cache, `${stamp}-${name}`);
          f.create({ overwrite: true });
          f.write(bytes);
          shown.push(f);
          return f.uri;
        };
        offered = {
          sizes: keep.map(i => looks.sizes[i]), levels: keep, start, preview: '', zooms: [], make: i => looks.make(keep[i]),
          kind: isSound ? 'sound' : 'video', items: keep.map(i => looks.items[i]),
          posters: keep.map(i => (looks.posters[i] ? write(`poster${i}.png`, looks.posters[i]!) : undefined)),
        };
        SendLog.note('sizes', keep.map(i => looks.sizes[i]).join(' '), start);
        choosing = true;
      }
    } else {
      const ready = await prepare(content);
      if (mine !== latest) return;
      checkSize(ready.name, sizeOf(ready));
      next = ready;
      made(ready);
    }
  } catch (e) {
    if (mine !== latest) return;
    throw e;
  } finally {
    if (mine === latest) { waited(kind, began); preparing(false); }
  }
  const go = after({ choosing, fresh });
  if (go.dismiss && router.canDismiss()) router.dismissAll();
  router.push(go.to);
}

// The sizes on offer. Choosing one cuts it into what is sent, which takes a moment, and moves on to the
// broadcast screen's source: `outgoing()`. The offer stays, for coming back from the broadcast to choose another size;
// leaving the screen discards it.
export const offering = () => offered;
export async function choose(i: number) {
  if (!offered) return;
  preparing(true);
  const began = Date.now();
  try {
    const ready = await offered.make(i);
    checkSize(ready.name, sizeOf(ready));
    next = ready;
    made(ready);
  } finally {
    waited('strips', began);
    preparing(false);
  }
}
export function discard() {
  offered = null;
  for (const f of shown) if (f.exists) f.delete();
  shown = [];
}

export const outgoing = () => next;

export const cannot = (e: unknown) => Alert.alert('Cannot broadcast this', (e as Error).message);

// Broadcasts a file. A `temporary` one, a recording or the picker's copy of a photo, is deleted once it
// has been read. Only ever from the app's own cache.
export async function sendFile(uri: string, name: string, mime: string, temporary = false) {
  const file = new File(uri);
  try {
    // Before reading it.
    checkSize(name, file.size ?? 0);
    await send({ name, mime, bytes: await file.bytes() });
  } finally {
    if (temporary && file.uri.startsWith(Paths.cache.uri) && file.exists) file.delete();
  }
}

export const sendText = (text: string, fresh = false) => send({ name: 'message.txt', mime: 'text/plain', bytes: new TextEncoder().encode(text) }, fresh);
