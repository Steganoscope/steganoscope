// The creatures of the phones that have greeted (lib/greeters.ts), drawn over the screen, upright and on top of
// everything, without catching a touch. They keep walking in the free ground of the screen and sniff each time their phone chirps; a creature
// heard loudly stays, and one heard faintly comes in and goes out again now and then. With reduced motion they stand
// where they are while they are there. Where there is no free ground there are none to see. The phone's own
// creature is never shown. Each is the sprite made from its phone's fingerprint (lib/creature.ts).
import { Canvas, Group, Path, Skia, type SkPath } from '@shopify/react-native-skia';
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { creatureOf } from '../lib/creature.ts';
import { SPRITE, appear, present, sniffArcs, standing, type Area, type Rect, type Roster } from '../lib/greeters.ts';
import { speakerOf } from '../lib/says.ts';
import type { Say } from './useFeedback.ts';

const RING = '#7FC0E8', NOSE = '#F8A5C2', WHITE = '#FFFFFF', INK = '#55616B', RED = '#D9453B';
const BALLOON_MS = 3000; // how long a creature goes on saying "!"

// A speech balloon above a creature, in the creature's unit cells: a pixel balloon with a red "!" and a tail to its head. The outline is the
// same shape drawn a half cell larger underneath, so that it shows on a white screen.
const BODY = [[1, -7, 6, 4], [0, -6, 8, 2]], TAIL = [[3, -3, 2, 1], [3.5, -2, 1, 0.8]];
const shape = (rects: number[][], grow: number) => {
  const p = Skia.Path.Make();
  for (const [x, y, w, h] of rects) p.addRect({ x: x - grow, y: y - grow, width: w + 2 * grow, height: h + 2 * grow });
  return p;
};
const balloon = { outline: shape([...BODY, ...TAIL], 0.5), fill: shape([...BODY, ...TAIL], 0), bar: shape([[3.5, -6.2, 1, 1.7]], 0), dot: shape([[3.5, -4.1, 1, 0.8]], 0) };

type Sprite = { body: SkPath; eyes: SkPath; colour: string };
const sprites = new Map<string, Sprite>();
function spriteOf(id: string, print: Uint8Array): Sprite {
  let s = sprites.get(id);
  if (!s) {
    const c = creatureOf(print), body = Skia.Path.Make(), eyes = Skia.Path.Make();
    const eye = new Set(c.eyes.map(([x, y]) => `${x},${y}`));
    for (const [x, y] of c.cells) (eye.has(`${x},${y}`) ? eyes : body).addRect({ x, y, width: 1.02, height: 1.02 });
    if (sprites.size > 80) sprites.clear();
    sprites.set(id, (s = { body, eyes, colour: c.colour }));
  }
  return s;
}

// A creature in unit cells (8 by 8), with its nose to the right, which a mirrored group turns to the left. `pose` is the
// stage of a sniff, 0 to 3, or null.
function Creature({ sprite, pose, presence, speaking }: { sprite: Sprite; pose: number | null; presence: number; speaking: boolean }) {
  const nose = useMemo(() => Skia.Path.MakeFromSVGString('M 8 4 h 1.4 v 1 h -1.4 z')!, []);
  const arcs = useMemo(() => [1, 2, 3].map(n => Skia.Path.MakeFromSVGString(`M ${9.4 + n * 0.9} ${4 - n * 0.55} Q ${10.2 + n * 0.9} 4.5 ${9.4 + n * 0.9} ${5 + n * 0.55}`)!), []);
  return (
    <>
      <Path path={sprite.body} color={sprite.colour} />
      <Path path={sprite.eyes} color={WHITE} />
      {speaking && <><Path path={balloon.outline} color={INK} /><Path path={balloon.fill} color={WHITE} /><Path path={balloon.bar} color={RED} /><Path path={balloon.dot} color={RED} /></>}
      {pose !== null && <Group transform={[{ translateX: pose % 2 ? 0.4 : 0 }]}><Path path={nose} color={NOSE} /></Group>}
      {pose !== null && arcs.slice(0, sniffArcs(pose, presence).count).map((a, i) => <Path key={i} path={a} color={RING} opacity={sniffArcs(pose, presence).strength} style="stroke" strokeWidth={0.35} strokeCap="round" />)}
    </>
  );
}

// The screen, what creatures are to keep off (null for nothing), and the top of the ground they may use.
export type Place = { width: number; height: number; avoid: Rect | null; top: number };

// `says` is what a reading phone just said, if the screen is a sender's: its creature says "!" in a balloon for a few seconds.
export function Greeters({ roster, place, says }: { roster: () => Roster; place: Place | null; says?: Say | null }) {
  const [now, setNow] = useState(Date.now), [still, setStill] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const s = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => s.remove();
  }, []);
  const shown = place ? present(roster(), now) : [];
  const speaker = says && now - says.at < BALLOON_MS ? speakerOf(roster(), says.alias) : null;
  // Quick while something moves, and slow otherwise, which is only to let the ones that left go.
  const lively = shown.length > 0 && (!still || !!speaker);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), lively ? 66 : 1000);
    return () => clearInterval(t);
  }, [lively]);
  if (!place) return null;

  const area: Area = { ...place, gap: 8 };
  const label = shown.length ? `${shown.length} ${shown.length === 1 ? 'phone' : 'phones'} nearby said hello` : '';
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Canvas style={StyleSheet.absoluteFill}>
        {shown.map(g => {
          const at = standing(g.id, now - g.first, g.presence, area);
          const spot = still ? at && { ...at, facing: 1 as const, sniff: null } : appear(g.id, now - g.first, g.presence, area, now - g.last);
          if (!spot) return null;
          const left = spot.facing < 0;
          return (
            <Group key={g.id} opacity={g.alpha} transform={[{ translateX: spot.x + (left ? SPRITE : 0) }, { translateY: spot.y }, { scaleX: (left ? -1 : 1) * (SPRITE / 8) }, { scaleY: SPRITE / 8 }]}>
              <Creature sprite={spriteOf(g.id, g.print)} pose={spot.sniff} presence={g.presence} speaking={g.id === speaker} />
            </Group>
          );
        })}
      </Canvas>
      {!!label && <View accessible accessibilityLabel={label} style={{ width: 1, height: 1 }} />}
    </View>
  );
}
