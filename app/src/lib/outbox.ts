// Hands what was picked, shared, typed or recorded to the broadcast screen.
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import { Alert } from 'react-native';
import { kb } from '../components/ui.tsx';
import { engine, type Content, type Parcel } from './engine.ts';
import { prepare } from './prepare.ts';
import { checkSendable, isPhoto } from './shared.ts';

let next: Parcel | null = null;
let busy = false;
const watchers = new Set<(busy: boolean) => void>();

// Whether something is being made ready, which takes a while for a long song.
export function watchPreparing(watch: (busy: boolean) => void) {
  watch(busy);
  watchers.add(watch);
  return () => { watchers.delete(watch); };
}
const preparing = (value: boolean) => { busy = value; for (const w of watchers) w(value); };

// A source file larger than this is not read at all.
const SOURCE = 100 * 1024 * 1024;

const checkSize = (name: string, size: number, most = engine.maxLen) => {
  if (size > most) throw new Error(`${name} is ${kb(size)}; up to ${kb(most)} can be broadcast.`);
};

export async function send(content: Content) {
  checkSendable(content.name, content.mime);
  preparing(true);
  try {
    const ready = await prepare(content);
    checkSize(ready.name, ready.segments.reduce((n, s) => n + s.length, 0));
    next = ready;
  } finally {
    preparing(false);
  }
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
    // Before reading it. Photos and sound are made smaller first.
    checkSize(name, file.size ?? 0, isPhoto(mime) || mime.startsWith('audio/') ? SOURCE : engine.maxLen);
    await send({ name, mime, bytes: await file.bytes() });
  } finally {
    if (temporary && file.uri.startsWith(Paths.cache.uri) && file.exists) file.delete();
  }
}

export const sendText = (text: string) => send({ name: 'message.txt', mime: 'text/plain', bytes: new TextEncoder().encode(text) });
