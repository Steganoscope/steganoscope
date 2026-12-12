// What a reading phone said, as the screens show it: which creature says "!" (the one whose fingerprint starts with the nickname the
// reader gave) and which icon fades in over the code. No React Native imports, so it is tested in Node (test/says.test.ts).
import type { Roster } from './greeters.ts';

// The creature that speaks: the one phone whose fingerprint starts with the nickname. One phone, not none and not several, and a
// nickname that is not known speaks through none.
export function speakerOf(r: Roster, nickname: Uint8Array | null): string | null {
  if (!nickname?.length) return null;
  const same = r.greeters.filter(g => nickname.every((b, i) => g.print[i] === b));
  return same.length === 1 ? same[0].id : null;
}

// The six pictures: slower, less dense, missed pieces, began at, has it all, and faster, which is greyed because it only follows a slower, and
// which stands for denser too.
export type Art = 'slower' | 'lessDense' | 'faster' | 'missed' | 'began' | 'done';
const ARTS: Record<string, { art: Art; grey: boolean }> = {
  slower: { art: 'slower', grey: false },
  lessDense: { art: 'lessDense', grey: false },
  faster: { art: 'faster', grey: true },
  moreDense: { art: 'faster', grey: true },
  missed: { art: 'missed', grey: false },
  began: { art: 'began', grey: false },
  allReceived: { art: 'done', grey: false },
};

// The icon for what was said, or null for what has none.
export function commandOf(kind: string): { art: Art; grey: boolean } | null {
  return Object.hasOwn(ARTS, kind) ? { ...ARTS[kind] } : null;
}

// What each picture is drawn from, in order: the name of an icon (components/ui.tsx) and whether it is the amber one that carries
// the meaning. Plain shapes, no words.
export type Glyph = 'gauge' | 'down' | 'up' | 'gridMany' | 'gridFew' | 'right' | 'hole' | 'question' | 'begin' | 'done';
export type Shape = { icon: Glyph; arrow?: boolean };
const SHAPES: Record<Art, Shape[]> = {
  slower: [{ icon: 'gauge' }, { icon: 'down', arrow: true }],
  lessDense: [{ icon: 'gridMany' }, { icon: 'right', arrow: true }, { icon: 'gridFew' }],
  faster: [{ icon: 'gauge' }, { icon: 'up', arrow: true }],
  missed: [{ icon: 'hole' }, { icon: 'question', arrow: true }],
  began: [{ icon: 'begin' }],
  done: [{ icon: 'done' }],
};
export const shapesOf = (art: Art): Shape[] => SHAPES[art].map(s => ({ ...s }));
