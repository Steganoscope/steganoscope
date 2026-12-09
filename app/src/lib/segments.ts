// How content is cut for broadcasting, so that each segment is of use as soon as it arrives. No React
// Native imports, so it is tested in Node (test/segments.test.ts).

export const CHUNK = 8192;

// Pieces of at most `size` bytes. What arrives this way is of use only once all of it has.
export function chunks(bytes: Uint8Array, size = CHUNK): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length || i === 0; i += size) out.push(bytes.slice(i, i + size));
  return out;
}

// ---- Text ---------------------------------------------------------------------------------------
//
// A long message is laid out in lines of the same few characters, and sent in pieces of a fixed number
// of lines, so that the receiver knows where every line goes before it has arrived and can lay each
// piece out on its own. Both ends use `wrapLines`, so they agree to the letter.

export const LINE_WIDTH = 21;  // characters in a line; a wide one (Chinese, emoji) counts as two
export const FITS_LINES = 6;   // a message of up to this many lines is shown whole, in large type
export const PIECE_LINES = 14; // lines in each piece of a longer one
const PIECE_MAX = 60000;

const wide = (c: number) => c >= 0x1100 && (c <= 0x115f || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
  (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) ||
  (c >= 0x1f300 && c <= 0x1faff) || c >= 0x20000);
const cost = (ch: string) => (wide(ch.codePointAt(0)!) ? 2 : 1);
const costOf = (word: string) => { let n = 0; for (const ch of word) n += cost(ch); return n; };

export type Line = { text: string; start: number }; // `start`: where the line begins in the text

// The lines of `text`, wrapped at spaces, and at `width` in a word that is longer. Each line says where
// it begins, and the lines run on from one another: the text between one `start` and the next is all
// the first one stands for. A new line begins at each line break, and a break at the very end adds none.
export function wrapLines(text: string, width = LINE_WIDTH): Line[] {
  const lines: Line[] = [];
  let pos = 0;
  do {
    const nl = text.indexOf('\n', pos), end = nl < 0 ? text.length : nl;
    let any = false, row: string[] = [], used = 0, begin = pos;
    const flush = () => { lines.push({ text: row.join(' '), start: begin }); row = []; used = 0; };
    for (const m of text.slice(pos, end).matchAll(/\S+/g)) {
      const at = pos + m.index!, size = costOf(m[0]);
      any = true;
      if (row.length && used + 1 + size > width) { flush(); begin = at; }
      if (size <= width) { row.push(m[0]); used += (row.length > 1 ? 1 : 0) + size; continue; }
      // A word longer than a line is cut where the line is full.
      let chunk = '', have = 0, from = at;
      for (const ch of m[0]) {
        if (have + cost(ch) > width) { row.push(chunk); flush(); from += chunk.length; begin = from; chunk = ''; have = 0; }
        chunk += ch; have += cost(ch);
      }
      row.push(chunk); used = have;
    }
    if (row.length || !any) flush();
    pos = end + 1;
  } while (pos < text.length);
  return lines;
}

// What a text is sent as: a short one whole (`lines` 0), a longer one in pieces of `per` lines, of
// which there are `lines` in all. The pieces are cut from the text itself, so put together they are it.
export function textParcel(text: string): { segments: Uint8Array[]; lines: number; per: number } {
  const lines = wrapLines(text), encoder = new TextEncoder();
  if (lines.length <= FITS_LINES) return { segments: [encoder.encode(text)], lines: 0, per: 0 };
  const segments: Uint8Array[] = [];
  for (let i = 0; i < lines.length; i += PIECE_LINES) {
    const piece = encoder.encode(text.slice(lines[i].start, lines[i + PIECE_LINES]?.start ?? text.length));
    if (piece.length > PIECE_MAX) throw new Error('There is too much blank space in this message.');
    segments.push(piece);
  }
  return { segments, lines: lines.length, per: PIECE_LINES };
}

const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
const PIECE_SECONDS = 1;

// AAC in ADTS cut between frames into pieces of about a second, each of which a player can take as
// it is. `pieceMs` is the length of every piece but the last, `ms` that of the whole.
export function soundPieces(adts: Uint8Array): { pieces: Uint8Array[]; pieceMs: number; ms: number } {
  const starts: number[] = [];
  let rate = 0, p = 0;
  while (p + 7 <= adts.length && adts[p] === 0xff && (adts[p + 1] & 0xf0) === 0xf0) {
    const length = ((adts[p + 3] & 3) << 11) | (adts[p + 4] << 3) | (adts[p + 5] >> 5);
    if (length < 7 || p + length > adts.length) break;
    rate = RATES[(adts[p + 2] >> 2) & 15] ?? 0;
    starts.push(p);
    p += length;
  }
  if (!starts.length || !rate) throw new Error('There is no sound in this file.');
  const per = Math.round((PIECE_SECONDS * rate) / 1024), pieces: Uint8Array[] = [];
  for (let i = 0; i < starts.length; i += per) pieces.push(adts.slice(starts[i], starts[i + per] ?? p));
  const ms = (frames: number) => Math.round((frames * 1024 * 1000) / rate);
  return { pieces, pieceMs: ms(Math.min(per, starts.length)), ms: ms(starts.length) };
}

// The height of the strips a picture of this height is sent in: about fifteen of them, a multiple of the
// 16 rows of the codec, and chosen so that the last is not a stub, which would get few codes and arrive
// last. Eight to twenty-four strips are allowed; among them, the cost is a distance from fifteen and the
// share by which the last falls short of nine tenths of the others.
export function stripHeight(height: number): number {
  let best = 32, cheapest = Infinity;
  for (let strip = 32; strip <= Math.max(32, Math.ceil(height / 16) * 16); strip += 16) {
    const count = Math.ceil(height / strip);
    if (count > 24 || (count < 8 && strip > 32)) continue;
    const last = (height - (count - 1) * strip) / strip, cost = Math.abs(count - 15) * 0.03 + Math.max(0, 0.9 - last);
    if (cost <= cheapest) { cheapest = cost; best = strip; } // a tie goes to the taller strip
  }
  return best;
}

// A WebP that moves says so in its extended header.
export const isMovingWebp = (b: Uint8Array) =>
  b.length > 20 && String.fromCharCode(b[12], b[13], b[14], b[15]) === 'VP8X' && (b[20] & 2) !== 0;

export function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
