// The small creature drawn for a sender: a pixel sprite made from the sender's key, so that the same phone is always
// the same creature and another phone is, in all likelihood, another one. It is a look, not a proof: two keys can
// share a creature, and someone can make keys until one looks like another. No React Native imports, so it is tested
// in Node (test/creature.test.ts).
import { fingerprintOf } from './fingerprint.ts';

export const CREATURE_SIZE = 8;
export const COLOURS = ['#E8604C', '#F2A93B', '#6CC04A', '#3FB8AF', '#5B8DEF', '#A66CFF', '#F06292', '#C9A66B'];

export type Creature = { cells: [number, number][]; eyes: [number, number][]; colour: string };

// FNV-1a over every byte of the key, so that a change anywhere in it changes the creature.
function seedOf(key: Uint8Array) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key[i], 0x01000193) >>> 0;
  return h;
}

// mulberry32, a small generator that gives the same numbers for the same seed on every phone.
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function creatureOf(key: Uint8Array): Creature {
  const r = random(seedOf(key)), last = CREATURE_SIZE - 1;
  const half = new Set<string>();
  const add = (x: number, y: number) => half.add(`${x},${y}`);
  for (let y = 1; y < 7; y++) {
    for (let x = 0; x < 4; x++) {
      if (x === 3 && y >= 2 && y <= 5) { add(x, y); continue; }
      if (r() < 0.62) add(x, y);
    }
  }
  for (let y = 2; y <= 5; y++) { add(2, y); add(3, y); } // the head always has a core
  if (r() < 0.6) { add(0, 0); add(1, 0); } // ears
  else if (r() < 0.5) add(3, 0); // an antenna, two wide once mirrored
  if (r() < 0.5) { add(1, 7); add(2, 7); } // feet
  const body = new Set<string>();
  for (const c of half) {
    const [x, y] = c.split(',').map(Number);
    body.add(c);
    body.add(`${last - x},${y}`);
  }
  const ey = r() < 0.5 ? 2 : 3, ex = r() < 0.5 ? 1 : 2;
  const eyes: [number, number][] = [[ex, ey], [last - ex, ey]];
  for (const [x, y] of eyes) body.add(`${x},${y}`);
  const colour = COLOURS[Math.floor(r() * COLOURS.length)];
  const cells = [...body].map(c => c.split(',').map(Number) as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return { cells, eyes, colour };
}

// The creature of a phone, from its whole key (33 bytes, as a signed broadcast shows it): the same one its greeting makes, which
// carries only the fingerprint of the key.
export const creatureOfKey = (key: Uint8Array): Creature => creatureOf(fingerprintOf(key));
