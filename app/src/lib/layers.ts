// What the receiver makes of the rungs of a picture: the header says how they are cut (`levels`, docs/protocol.md),
// and this says which of the tiles that have arrived go where. No React Native imports, so it is tested in Node
// (test/layers.test.ts). Everything read from the header is bounded here, before anything is made of it.
import type { Item } from './receive.ts';

// One rung: a whole picture of its own size, cut into tiles of `tile` pixels (fewer at the right and bottom edges).
// `first` is the number of the segment that holds its first tile, tiles going along a row and then down.
export type Rung = { width: number; height: number; tile: number; cols: number; rows: number; first: number };

export const MAX_RUNGS = 8, MAX_SIDE = 16384, MAX_TILES = 4096, MIN_TILE = 16;

// The rungs `levels` lists, smallest first, or none if it is empty, not as the format says, or does not add up to
// `segments`. A picture without rungs is drawn as one piece.
export function parseLevels(levels: string, segments: number): Rung[] {
  if (!levels || levels === '-') return [];
  const rungs: Rung[] = [];
  let first = 0;
  for (const text of levels.split(',')) {
    const m = /^([0-9]{1,5})x([0-9]{1,5})x([0-9]{1,5})$/.exec(text);
    if (!m || rungs.length >= MAX_RUNGS) return [];
    const [width, height, tile] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE || tile < MIN_TILE || tile % 16 !== 0 || tile > MAX_SIDE) return [];
    const cols = Math.ceil(width / tile), rows = Math.ceil(height / tile), last = rungs.at(-1);
    if (cols * rows > MAX_TILES || (last && (width < last.width || height < last.height || (width === last.width && height === last.height)))) return [];
    rungs.push({ width, height, tile, cols, rows, first });
    first += cols * rows;
  }
  return first === segments ? rungs : [];
}

// A picture that has a preview, or tiles: what can be drawn and saved before it is whole.
export const previewing = (item: Item) => parseLevels(item.header.levels, item.header.segments).length > 0 && item.header.content.length > 0;

// One thing to draw, in the pixels of the largest rung. `layer` is 'preview' or the rung it comes from; `index` is the
// number of the segment (from 0) for a tile.
export type Drawn = { layer: 'preview' | number; index: number; x: number; y: number; width: number; height: number };

// The preview over the whole picture, then the tiles of each rung that have arrived, the smallest rung first so that
// each is drawn over the ones below it.
export function drawing(item: Item): Drawn[] {
  const { header, parts } = item, rungs = parseLevels(header.levels, header.segments);
  if (!rungs.length) return [];
  const out: Drawn[] = [];
  if (header.content.length) out.push({ layer: 'preview', index: -1, x: 0, y: 0, width: header.width, height: header.height });
  rungs.forEach((r, layer) => {
    const kx = header.width / r.width, ky = header.height / r.height;
    for (let t = 0; t < r.cols * r.rows; t++) {
      if (!parts[r.first + t]) continue;
      const x = (t % r.cols) * r.tile, y = Math.floor(t / r.cols) * r.tile;
      out.push({ layer, index: r.first + t, x: x * kx, y: y * ky, width: Math.min(r.tile, r.width - x) * kx, height: Math.min(r.tile, r.height - y) * ky });
    }
  });
  return out;
}
