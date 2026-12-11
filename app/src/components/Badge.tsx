// The round badge at the lower-right corner of what is drawn: who vouches for the transfer. Drawn upright on the
// receiver's own screen (not in the perspective of the code), about 22 points in radius around (0, 0).
//   Signed: the sender's creature in a blue ring, with a closed gold padlock.
//   Not signed (no key on that phone, or a proof that does not check): a dashed grey ring with "?" and an open padlock.
// It says nothing about what is drawn, which is drawn the same either way.
import { Circle, DashPathEffect, Group, Path, Rect, RoundedRect, Skia } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { creatureOf } from '../lib/creature.ts';
import type { Vouch } from '../lib/vouch.ts';

export const BADGE_RADIUS = 22;
const BACK = '#12293A', DARK = '#0A1822', RING = '#7FC0E8', GOLD = '#F2C14E', GREY = '#8CA0AE';
const CELL = 3.5;

// A padlock with its body's top-left corner at (x, y) and its width `s`. Open: the shackle is fixed on one leg near the
// body's edge, its arch swung out sideways past the body, the free leg hanging outside it.
function padlock(x: number, y: number, s: number, closed: boolean) {
  const shut = `M ${x + s * 0.28} ${y} v ${-s * 0.28} a ${s * 0.22} ${s * 0.22} 0 0 1 ${s * 0.44} 0 v ${s * 0.28}`;
  const open = `M ${x + s * 0.7} ${y} v ${-s * 0.35} a ${s * 0.3} ${s * 0.3} 0 0 1 ${s * 0.6} 0 v ${s * 0.25}`;
  return Skia.Path.MakeFromSVGString(closed ? shut : open)!;
}

export function Badge({ vouch }: { vouch: Vouch }) {
  const r = BADGE_RADIUS, signed = vouch.signed, ink = signed ? GOLD : GREY;
  const creature = useMemo(() => (vouch.signed ? creatureOf(vouch.sender) : null), [vouch]);
  const lock = useMemo(() => padlock(r - 9, r - 6, 12, signed), [signed]);
  const qmark = useMemo(() => Skia.Path.MakeFromSVGString('M -6 -5 C -6 -12 6 -12 6 -5 C 6 -1 0 -1 0 3')!, []);
  return (
    <Group>
      {creature ? (
        <>
          <Circle cx={0} cy={0} r={r} color={BACK} />
          <Circle cx={0} cy={0} r={r} color={RING} style="stroke" strokeWidth={3} />
          {creature.cells.map(([a, b]) => (
            <Rect key={`${a},${b}`} x={-14 + a * CELL} y={-15 + b * CELL} width={CELL + 0.1} height={CELL + 0.1} color={creature.colour} />
          ))}
          {creature.eyes.map(([a, b]) => (
            <Rect key={`e${a},${b}`} x={-14 + a * CELL} y={-15 + b * CELL} width={CELL + 0.1} height={CELL + 0.1} color="#FFFFFF" />
          ))}
        </>
      ) : (
        <>
          <Circle cx={0} cy={0} r={r} color={BACK} opacity={0.55} />
          <Circle cx={0} cy={0} r={r} color={GREY} style="stroke" strokeWidth={2.5}><DashPathEffect intervals={[4, 4]} /></Circle>
          <Path path={qmark} color={GREY} style="stroke" strokeWidth={3} strokeCap="round" strokeJoin="round" />
          <Circle cx={0} cy={8.5} r={1.9} color={GREY} />
        </>
      )}
      {/* The padlock sits on a dark disc at the ring's lower right; an open shackle swings out wider, so its disc is too. */}
      <Circle cx={r - 3 + (signed ? 0 : 1)} cy={r - 3} r={signed ? 10 : 12} color={DARK} />
      <Path path={lock} color={ink} style="stroke" strokeWidth={12 * 0.14} strokeCap="round" />
      <RoundedRect x={r - 9} y={r - 6} width={12} height={8.4} r={1.4} color={ink} />
    </Group>
  );
}
