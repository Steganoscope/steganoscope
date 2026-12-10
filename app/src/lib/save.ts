// Saving what arrived, only when asked: a picture as a sticker, sound as it is, both through the
// phone's share menu, and text as text.
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';
import { sticker } from './pictures.ts';
import type { Item } from './receive.ts';
import { join } from './segments.ts';
import { soundView } from './soundrungs.ts';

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

export type Saved = { share: () => Promise<unknown>; sticker?: string };

export function prepareSave(item: Item): Saved {
  const { mime, name } = item.header, bytes = () => join(soundView(item).parts as Uint8Array[]);
  if (mime.startsWith('text/')) return { share: () => Share.share({ message: new TextDecoder().decode(bytes()) }) };
  if (mime.startsWith('image/')) {
    const uri = keep('sticker.png', sticker(item));
    return { sticker: uri, share: () => Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png' }) };
  }
  // The name comes from the sender: letters, digits and a few signs only, so that it stays a name.
  const safe = name.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 40) || 'sound';
  const uri = keep(`${safe}.aac`, bytes());
  return { share: () => Sharing.shareAsync(uri, { mimeType: 'audio/aac' }) };
}
