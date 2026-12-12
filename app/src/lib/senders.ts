// The senders whose content was saved on this phone: just their keys, so that the shield can show a tick for one saved
// from before. A list of the keys' hex, oldest first, kept in the app's own storage (components/useKnown.ts) and bounded.
// It holds nothing but keys of signed senders; there is no name, time or content. No React Native imports, so it is
// tested in Node (test/senders.test.ts).

export const MOST = 500;
const KEY_BYTES = 33, LINE = KEY_BYTES * 2;
const MAX_TEXT = MOST * (LINE + 2) + 16; // what a file of the most could be; anything past it is not read

const hexOf = (key: Uint8Array) => Array.from(key, b => b.toString(16).padStart(2, '0')).join('');

export const knows = (list: readonly string[], key: Uint8Array) => key.length === KEY_BYTES && list.includes(hexOf(key));

// The list with this key last (newest); the oldest go once there are more than MOST. A key of the wrong size is left out.
export function remember(list: readonly string[], key: Uint8Array): string[] {
  if (key.length !== KEY_BYTES) return [...list];
  const id = hexOf(key), next = [...list.filter(k => k !== id), id];
  return next.length > MOST ? next.slice(next.length - MOST) : next;
}

export const forget = (list: readonly string[], key: Uint8Array): string[] => (key.length === KEY_BYTES ? list.filter(k => k !== hexOf(key)) : [...list]);

export const serialize = (list: readonly string[]) => list.join('\n');

// What a file holds: one key in hex to a line. Lines that are not keys, repeats and anything past the bound are dropped.
export function parse(text: string): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const line of text.slice(0, MAX_TEXT).split(/\r?\n/)) {
    const k = line.trim().toLowerCase();
    if (k.length !== LINE || !/^[0-9a-f]+$/.test(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(k);
  }
  return out.length > MOST ? out.slice(out.length - MOST) : out;
}
