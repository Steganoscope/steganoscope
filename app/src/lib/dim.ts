// While a code is broadcast the screen is at full brightness, for the camera that reads it. Only the code needs that: the rest of the screen
// is drawn under a dark layer that leaves it as dim as the system had it, with a hole where the code is. The hardware has one brightness for the
// whole screen, so this makes the rest look dim; it does not make the screen give less light. No React Native imports, so it is tested in Node
// (test/dim.test.ts).

export type Rect = { x: number; y: number; w: number; h: number };

const MOST = 0.85; // however dim the system is, the controls stay to be seen
const GAMMA = 2.2; // a screen's light is its drawn value to this power, so the layer is worked out in drawn values
const LEAST = 0.02; // a layer fainter than this is not there

// How dark the layer is, from 0 (none) to MOST, for the system's brightness from 0 to 1 (undefined when it is not known). The light that
// remains of the page is that share of what it gives at full brightness.
export function dimOf(system: number | undefined): number {
  if (system === undefined || !Number.isFinite(system)) return 0;
  const b = Math.min(1, Math.max(0, system));
  const dark = 1 - Math.pow(b, 1 / GAMMA);
  return dark < LEAST ? 0 : Math.min(MOST, dark);
}

// The strips of the screen around `hole`, above, below, left and right of it, cut to the screen; none where the hole reaches the edge. No
// hole, or one with no size, gives none: the screen is left as it is.
export function around(screen: { width: number; height: number }, hole: Rect | null): Rect[] {
  if (!hole || !(hole.w > 0) || !(hole.h > 0)) return [];
  const x0 = Math.max(0, hole.x), y0 = Math.max(0, hole.y);
  const x1 = Math.min(screen.width, hole.x + hole.w), y1 = Math.min(screen.height, hole.y + hole.h);
  if (x1 <= x0 || y1 <= y0) return [{ x: 0, y: 0, w: screen.width, h: screen.height }];
  const strips: Rect[] = [
    { x: 0, y: 0, w: screen.width, h: y0 },
    { x: 0, y: y1, w: screen.width, h: screen.height - y1 },
    { x: 0, y: y0, w: x0, h: y1 - y0 },
    { x: x1, y: y0, w: screen.width - x1, h: y1 - y0 },
  ];
  return strips.filter(r => r.w > 0 && r.h > 0);
}
