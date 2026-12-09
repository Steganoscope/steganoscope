// Which piece of sound to play next, while pieces are still arriving and after. No React Native
// imports, so it is tested in Node (test/playorder.test.ts).
import type { Item } from './receive.ts';

// How long, in milliseconds, sound waits for a piece that has not arrived before it goes on without it.
export const MAX_WAIT = 2000;

// Sound starts at once, from the first piece that has arrived, counting from where the sender was when it
// came into view, then goes on in order. `after` is the piece queued last, or null at the start, and
// `waited` is how long it has been waiting for the piece that follows. Returns null to wait for the next
// piece. A missing piece is waited for up to MAX_WAIT, which is better than a gap or a jump while it is
// about to arrive; after that the next piece that has arrived is played, and the missing one is picked up
// when the sound comes round again. If nothing else has arrived, it goes on waiting.
export function nextPiece(after: number | null, { parts, first }: Item, waited = 0): number | null {
  const n = parts.length;
  if (after !== null) {
    const next = (after + 1) % n;
    if (parts[next]) return next;
    if (waited < MAX_WAIT) return null;
    for (let d = 2; d < n; d++) if (parts[(after + d) % n]) return (after + d) % n;
    return null;
  }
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
