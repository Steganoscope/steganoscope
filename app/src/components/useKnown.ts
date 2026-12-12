// The senders whose content was saved on this phone (lib/senders.ts), kept in a small file in the app's own storage and
// read once when the app starts. A file that cannot be read or written leaves the list as it is in memory: nothing is
// known after the app closes, and nothing fails.
import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { knows, parse, remember, serialize } from '../lib/senders.ts';

let list: string[] = [];
let version = 0;
const listeners = new Set<() => void>();
const file = () => new File(Paths.document, 'senders.txt');
const changed = () => { version++; listeners.forEach(l => l()); };

(async () => {
  try {
    const f = file();
    if (f.exists) { list = parse(await f.text()); changed(); }
  } catch {}
})();

// Notes that content from this sender was saved.
export function saved(sender: Uint8Array) {
  const next = remember(list, sender);
  if (next.length === list.length && next.every((k, i) => k === list[i])) return;
  list = next;
  changed();
  try { const f = file(); f.create({ overwrite: true }); f.write(serialize(list)); } catch {}
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

// Whether content from a phone with this key was saved here before.
export function useKnown(): (key: Uint8Array) => boolean {
  useSyncExternalStore(subscribe, () => version);
  return key => knows(list, key);
}
