// The shield on the corner of a received code, as if it were printed on the code on the sender's screen (it is not: it
// is drawn here, on the receiver's own screen, and covered as soon as the content is drawn over the code). Drawn in the
// code's own square of `side` units, so that it follows the code in perspective; about 78 % opaque, so the modules show
// through. See lib/crest.ts for what its three marks say.
import { Group, Path, Skia, type SkPath } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { creatureOf, creatureOfKey } from '../lib/creature.ts';
import { crestPixels, CREST_W } from '../lib/crest.ts';
import type { Vouch } from '../lib/vouch.ts';

const NONE = creatureOf(new Uint8Array(8)); // what an empty shield ghosts when there is no sender key to take a creature from

export function Shield({ vouch, greeted, known, side }: { vouch: Vouch; greeted: (key: Uint8Array) => boolean; known: (key: Uint8Array) => boolean; side: number }) {
  const marks = { signed: vouch.signed, greeted: vouch.signed && greeted(vouch.sender), known: vouch.signed && known(vouch.sender) };
  const paths = useMemo(() => {
    const by = new Map<string, SkPath>();
    for (const p of crestPixels(marks, vouch.signed ? creatureOfKey(vouch.sender) : NONE)) {
      let path = by.get(p.colour);
      if (!path) by.set(p.colour, (path = Skia.Path.Make()));
      path.addRect({ x: p.x, y: p.y, width: 1.03, height: 1.03 });
    }
    return [...by];
  }, [vouch, marks.greeted, marks.known]);
  const cell = (side * 0.19) / CREST_W; // about a fifth of the code's width
  return (
    <Group opacity={0.78} transform={[{ translateX: side * 0.771 }, { translateY: side * 0.733 }, { scale: cell }]}>
      {paths.map(([colour, path]) => <Path key={colour} path={path} color={colour} />)}
    </Group>
  );
}
