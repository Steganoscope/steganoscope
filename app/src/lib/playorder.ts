// Which piece of sound to play next, while pieces are still arriving and after. No React Native
// imports, so it is tested in Node (test/playorder.test.ts).
import type { Item } from './receive.ts';

// `after` is the piece queued last, or null at the start. Returns null to wait.
export function nextPiece(after: number | null, { parts, first, latest }: Item): number | null {
  const n = parts.length;
  if (after === null) return parts[first] ? first : null;
  const next = (after + 1) % n;
  if (parts[next]) return next;
  // It is missing. If the sender has gone past it, it will not be back for a whole round: carry on
  // with what there is, and hear it the next time through.
  const past = (latest - next + n) % n;
  if (past === 0 || past > n / 2) return null;
  for (let i = 1; i <= past; i++) if (parts[(next + i) % n]) return (next + i) % n;
  return null;
}
