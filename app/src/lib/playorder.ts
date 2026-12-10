// Which piece of sound to play next, while pieces are still arriving and after. No React Native
// imports, so it is tested in Node (test/playorder.test.ts).
import type { Item } from './receive.ts';

// Sound starts at once, from the first piece that has arrived, counting from where the sender was when it
// came into view, then goes on in order. `after` is the place queued last, or null at the start. Returns
// null to wait for the next piece: one that is missing is waited for and picked up when it has arrived
// (lib/buffering.ts says when to go on, and when a short hole is left out). At the end it goes round to the beginning.
export function nextPiece(after: number | null, { parts, first }: Item): number | null {
  const n = parts.length;
  if (after !== null) { const next = (after + 1) % n; return parts[next] ? next : null; }
  for (let d = 0; d < n; d++) if (parts[(first + d) % n]) return (first + d) % n;
  return null;
}

// Where a drag to piece `want` lands: that piece if it has arrived, else the nearest one that has
// (the earlier one on a tie). Null if none has.
export function nearestReady(parts: (Uint8Array | undefined)[], want: number): number | null {
  const n = parts.length;
  for (let d = 0; d < n; d++) {
    if (want - d >= 0 && parts[want - d]) return want - d;
    if (want + d < n && parts[want + d]) return want + d;
  }
  return null;
}
