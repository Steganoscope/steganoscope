#!/usr/bin/env node
// Turns APP_KEYS into generated/app-keys.inc, which cpp/AppKeys.cpp compiles in. Run by the iOS and
// Android builds. APP_KEYS comes from the environment, or else from app/.env.local: keys of 32 bytes
// in base64url, comma-separated, current first. Without it the build has no keys.
//
// Each key is stored as three pieces that must be combined, so that it is not one constant in the
// app. That only raises the effort of copying it: the app works offline and holds all it needs.
// The pieces are derived from the key, so the same keys give the same file.
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function appKeys(env = process.env) {
  let value = env.APP_KEYS;
  const local = new URL('../../app/.env.local', import.meta.url);
  if (value === undefined && existsSync(local)) {
    value = readFileSync(local, 'utf8').match(/^\s*(?:export\s+)?APP_KEYS\s*=\s*["']?([^"'#\n]*)/m)?.[1];
  }
  return (value ?? '').split(/[\s,]+/).filter(Boolean).map(k => {
    if (!/^[A-Za-z0-9_-]{43}$/.test(k)) throw new Error('APP_KEYS: each key is 32 bytes, base64url');
    return Buffer.from(k, 'base64url');
  });
}

// The three pieces of one key; their exclusive-or is the key.
export function pieces(key) {
  const [a, b] = ['a', 'b'].map(label => createHmac('sha256', key).update(label).digest());
  return [a, b, Buffer.from(key.map((x, i) => x ^ a[i] ^ b[i]))];
}

function write() {
  const split = appKeys().map(pieces);
  const array = i => (split.length ? split.flatMap(p => [...p[i]]) : [0]).join(',');
  const text = [
    '// Written by scripts/keys.mjs from APP_KEYS. Do not commit or share this file.',
    `static constexpr unsigned KEY_COUNT = ${split.length};`,
    ...['A', 'B', 'C'].map((name, i) => `static const volatile unsigned char PIECE_${name}[] = {${array(i)}};`),
    '',
  ].join('\n');
  const dir = new URL('../generated/', import.meta.url), file = new URL('app-keys.inc', dir);
  mkdirSync(dir, { recursive: true });
  // Left alone when unchanged, so that nothing is compiled again.
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
  console.log(`app keys in this build: ${split.length}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) write();
