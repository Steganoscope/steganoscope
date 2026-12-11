// The shield drawn on a received code's corner. Three marks, each answering one question about the sender:
//   the creature, in its colour, if a phone with that key greeted (lib/greeters.ts), else only its outline;
//   the padlock, closed and gold, if the broadcast is signed (the sender's phone vouches for its pieces), else open and grey;
//   the mark, a green tick, if content from that key was saved on this phone before (lib/senders.ts), else a question mark.
// The body is always dark, and the edge is blue only when all three are yes. A look, not a name or a proof. As pixels on a
// 20 by 24 grid, so that it is the same wherever it is drawn. No React Native imports, so it is tested in Node
// (test/crest.test.ts).
import type { Creature } from './creature.ts';

export const CREST_W = 20, CREST_H = 24;
export const PALETTE = {
  shieldfill: '#12293A', shieldedge: '#8FC1E3', shieldedgeNew: '#9AAAB6', ghost: '#9AAAB6',
  lock: '#F2C14E', lockNew: '#9AAAB6', tick: '#7BE08A', question: '#9AAAB6',
};

export type Pixel = { x: number; y: number; colour: string };
type Cells = [number, number][];

// The shield: a wide top, narrowing to a point.
const WIDTHS = [18, ...Array(14).fill(20), 18, 16, 14, 12, 10, 8, 6, 4, 2];
const mask = new Set<string>();
WIDTHS.forEach((w, y) => { for (let x = (CREST_W - w) / 2; x < (CREST_W - w) / 2 + w; x++) mask.add(`${x},${y}`); });
const edgeOf = (set: Set<string>, [x, y]: [number, number]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`));
const cellsOf = (set: Set<string>): Cells => [...set].map(c => c.split(',').map(Number) as [number, number]);
const OUTLINE = cellsOf(mask).filter(c => edgeOf(mask, c)), INSIDE = cellsOf(mask).filter(c => !edgeOf(mask, c));

const grid = (rows: string[]): Cells => rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === 'X' ? [[x, y] as [number, number]] : [])));
const TICK = grid(['....X', 'X..X.', '.XX..', '.X...']);
const QUESTION = grid(['.XX.', 'X..X', '..X.', '....', '..X.']);

// A small padlock, its body's top-left at (0, 3): closed, the shackle is an arch over the body; open, it is swung out to
// the left, fixed on one leg.
const LOCK_BODY: Cells = Array.from({ length: 5 * 4 }, (_, i) => [i % 5, 3 + Math.floor(i / 5)]);
const SHACKLE_CLOSED: Cells = [[1, 0], [2, 0], [3, 0], [1, 1], [3, 1], [1, 2], [3, 2]];
const SHACKLE_OPEN: Cells = [[1, 0], [0, 0], [-1, 0], [-2, 0], [1, 1], [-2, 1], [1, 2], [-2, 2]];

// The padlock's cells on the shield's grid, closed or open.
export const padlockCells = (closed: boolean): Cells => [...(closed ? SHACKLE_CLOSED : SHACKLE_OPEN), ...LOCK_BODY].map(([x, y]) => [x + 5, y + 12]);

export type Marks = { greeted: boolean; signed: boolean; known: boolean };

// The pixels of the shield, in the order to paint them (a later one covers an earlier). `creature` is the sender's, or one to
// ghost when there is none. A broadcast that is not signed has no key, so it has neither greeted nor been saved.
export function crestPixels(marks: Marks, creature: Creature): Pixel[] {
  const signed = marks.signed, greeted = signed && marks.greeted, known = signed && marks.known;
  const out: Pixel[] = [];
  const put = (cells: Cells, colour: string, dx = 0, dy = 0) => { for (const [x, y] of cells) out.push({ x: x + dx, y: y + dy, colour }); };
  const body = new Set(creature.cells.map(([x, y]) => `${x},${y}`));
  const ghost = cellsOf(body).filter(c => edgeOf(body, c));
  put(INSIDE, PALETTE.shieldfill);
  put(OUTLINE, greeted && signed && known ? PALETTE.shieldedge : PALETTE.shieldedgeNew);
  if (greeted) { put(creature.cells, creature.colour, 6, 2); put(creature.eyes, '#FFFFFF', 6, 2); }
  else { put(ghost, PALETTE.ghost, 6, 2); put(creature.eyes, PALETTE.ghost, 6, 2); }
  const lock = signed ? PALETTE.lock : PALETTE.lockNew;
  put(signed ? SHACKLE_CLOSED : SHACKLE_OPEN, lock, 5, 12);
  put(LOCK_BODY, lock, 5, 12);
  if (known) put(TICK, PALETTE.tick, 12, 13); else put(QUESTION, PALETTE.question, 12, 13);
  return out;
}
