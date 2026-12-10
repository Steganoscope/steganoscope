// Checks a built app: the keys must be compiled into it (their pieces are there), and no key may be
// readable as it is. Returns what is wrong, or nothing. Never prints a key.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { appKeys, pieces } from '../../native/scripts/keys.mjs';

export function checkKeys(app, keys = appKeys()) {
  const files = readdirSync(app, { recursive: true, withFileTypes: true })
    .filter(e => e.isFile())
    .map(e => readFileSync(join(e.parentPath, e.name)));
  const found = bytes => files.some(f => f.includes(bytes));
  if (!keys.length) return 'APP_KEYS is not set.';
  for (const key of keys) {
    const plain = [key, key.toString('base64url'), key.toString('base64'), key.toString('hex'), key.toString('hex').toUpperCase()];
    if (plain.some(found)) return 'a key can be read in the built app as it is.';
    if (!pieces(key).every(found)) return 'the built app does not have the keys.';
  }
}
