// Saving what arrived, only when asked: a picture as a sticker, a document as the file it was, sound as it is, a clip as an mp4 once all of it is here, all through the
// phone's share menu, and text as text.
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';
import video from '../../modules/steganoscope-video';
import { documentFileName, fileBytes, isDocument, UTI } from './documents.ts';
import { sticker } from './pictures.ts';
import type { Item } from './receive.ts';
import { join } from './segments.ts';
import { soundView } from './soundrungs.ts';
import { clipOf } from './videosave.ts';

// Files handed to the share menu wait here: the app they go to may read them after the menu closes.
const folder = () => new Directory(Paths.cache, 'saved');

export function forgetSaved() {
  try { if (folder().exists) folder().delete(); } catch {}
}

function keep(name: string, bytes: Uint8Array) {
  forgetSaved();
  folder().create({ intermediates: true });
  const file = new File(folder(), name);
  file.create();
  file.write(bytes);
  return file.uri;
}

// A place in the folder for a file that something else writes.
function place(name: string) {
  forgetSaved();
  folder().create({ intermediates: true });
  return new File(folder(), name).uri;
}

// The name comes from the sender: letters, digits and a few signs only, so that it stays a name.
const safeName = (name: string, fallback: string) => name.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 40) || fallback;

export type Saved = { share: () => Promise<unknown>; sticker?: string };

export function prepareSave(item: Item): Saved {
  const { mime, name } = item.header, bytes = () => join(soundView(item).parts as Uint8Array[]);
  if (isDocument(mime)) {  // only the file as it was sent, and only once all of it is here
    const whole = fileBytes(item);
    if (!whole) throw new Error('The whole document has to arrive first.');
    const uri = keep(documentFileName(name, mime), whole);
    return { share: () => Sharing.shareAsync(uri, { mimeType: mime, UTI: UTI[mime] }) };
  }
  if (mime.startsWith('text/')) return { share: () => Share.share({ message: new TextDecoder().decode(bytes()) }) };
  if (mime.startsWith('image/')) {
    const uri = keep('sticker.png', sticker(item));
    return { sticker: uri, share: () => Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png' }) };
  }
  if (mime.startsWith('video/')) {
    const whole = clipOf(item);
    if (!whole) throw new Error('The whole clip has to arrive first.');
    const codec = video;
    if (!codec) throw new Error('A video can be saved on an iPhone only, for now.');
    const uri = place(`${safeName(name, 'video')}.mp4`);
    return { share: async () => { await codec.mux(uri, whole.sps, whole.pps, whole.width, whole.height, whole.groups, whole.audio); return Sharing.shareAsync(uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4' }); } };
  }
  const uri = keep(`${safeName(name, 'sound')}.aac`, bytes());
  return { share: () => Sharing.shareAsync(uri, { mimeType: 'audio/aac' }) };
}
