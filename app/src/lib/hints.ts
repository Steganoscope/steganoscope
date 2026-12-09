// Which hint, if any, the camera screen shows now. Hints appear after a moment, stay a few seconds and
// fade, so they never stay for good. No React Native imports, so it is tested in Node (test/hints.test.ts).
import type { Quad } from './quad.ts';

export const HINT = { after: 1000, stays: 4000, again: 13_000 };
export type Hint = 'stream' | 'back' | null;

// `since` is when the screen was opened, ✕ was pressed, or the code went out of view.
export function hintAt({ received, visible }: { received: boolean; visible: boolean }, since: number, now: number): Hint {
  const e = now - since;
  if (received) return !visible && e >= HINT.after && e < HINT.after + HINT.stays ? 'back' : null;
  // Nothing received: the hint comes round again from time to time, until something arrives.
  const at = e % HINT.again;
  return e >= HINT.after && at >= HINT.after && at < HINT.after + HINT.stays ? 'stream' : null;
}

// Which way a code went when it left the camera's view: the angle, in radians clockwise from "right" (as on a
// screen, where y grows downwards), from the middle of the screen towards where the code was last seen.
// Null when that was near the middle: it vanished there, so there is no way to point.
export function wayOut(quad: Quad | null, width: number, height: number): number | null {
  if (!quad || width <= 0 || height <= 0) return null;
  const x = quad.reduce((n, p) => n + p.x, 0) / 4 - width / 2, y = quad.reduce((n, p) => n + p.y, 0) / 4 - height / 2;
  return Math.hypot(x / width, y / height) < 0.25 ? null : Math.atan2(y, x);
}
