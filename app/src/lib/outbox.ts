// Hands what was picked, shared, typed or recorded to the broadcast screen.
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import { Alert } from 'react-native';
import { kb } from '../components/ui.tsx';
import { engine, type Content } from './engine.ts';
import { shrink } from './photo.ts';
import { checkShowable, isPhoto } from './shared.ts';

let next: Content | null = null;

const checkSize = (name: string, size: number) => {
  if (size > engine.maxLen) throw new Error(`${name} is ${kb(size)}; up to ${kb(engine.maxLen)} can be broadcast.`);
};

export async function send(content: Content) {
  checkShowable(content.name, content.mime);
  const ready = await shrink(content);
  checkSize(ready.name, ready.bytes.length);
  next = ready;
  if (router.canDismiss()) router.dismissAll();
  router.push('/broadcast');
}

export const outgoing = () => next;

export const cannot = (e: unknown) => Alert.alert('Cannot broadcast this', (e as Error).message);

// Broadcasts a file. A `temporary` one, a recording or the picker's copy of a photo, is deleted once it
// has been read. Only ever from the app's own cache.
export async function sendFile(uri: string, name: string, mime: string, temporary = false) {
  const file = new File(uri);
  try {
    if (!isPhoto(mime)) checkSize(name, file.size ?? 0); // before reading it; a photo is shrunk first
    await send({ name, mime, bytes: await file.bytes() });
  } catch (e) {
    cannot(e);
  } finally {
    if (temporary && file.uri.startsWith(Paths.cache.uri) && file.exists) file.delete();
  }
}

export const sendText = (text: string) => send({ name: 'message.txt', mime: 'text/plain', bytes: new TextEncoder().encode(text) });
