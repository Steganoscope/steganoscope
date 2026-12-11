// Which columns of a sound's wave are drawn, how clear each is, and where a missing second shows as a dot. One function for the sound
// view and for the strip of a clip, so the two draw the same. No React Native imports, so it is tested in Node (test/wavecolumns.test.ts).

// `present[k]`: the piece k has come. `bars`: the columns in the whole wave. `length` and `piece`: the sound's length and a piece's, in
// the same unit (with either missing, the pieces share the columns equally). `holes`: pieces missing between pieces that have come. `clarity[k]`: how
// clear the piece is, from 0 to 1 (1 where nothing is said).
export function waveShape(present: boolean[], bars: number, length: number, piece: number, holes: number[], clarity: (number | undefined)[]) {
  const per = length && piece ? (piece / length) * bars : bars / Math.max(1, present.length); // columns in one piece
  const columns: number[] = [], clear: number[] = [];
  present.forEach((here, k) => {
    if (!here) return;
    const from = Math.floor(k * per), to = k === present.length - 1 ? bars : Math.min(bars, Math.floor((k + 1) * per));
    for (let i = from; i < to; i++) { columns.push(i); clear[i] = clarity[k] ?? 1; }
  });
  const dots = [...new Set(holes.map(k => Math.min(bars - 1, Math.floor((k + 0.5) * per))))];
  return { columns, clear, dots };
}
