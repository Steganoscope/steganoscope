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
// A text up to what a header holds is sent whole. A longer one is cut by size into pieces of at most a code each,
// at the end of a line where it can be, so that put together they are the text and each can be read on arrival.

export const TEXT_WHOLE = 4096; // a text up to this size travels inside the header (INLINE in native/core/stream.hpp)
export const TEXT_PIECE = 2800; // about what a code holds

const bytesOf = (cp: number) => (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4);

export function textPieces(text: string): Uint8Array[] {
  const encoder = new TextEncoder(), whole = encoder.encode(text);
  if (whole.length <= TEXT_WHOLE) return [whole];
  const pieces: Uint8Array[] = [];
  let from = 0, rest = whole.length;
  for (;;) {
    // What is left is shared evenly among as few pieces as a code each takes, and the first is cut off: at the end of a
    // line if one ends in its last fifth, else at a space, else between two characters.
    const left = Math.ceil(rest / TEXT_PIECE);
    if (left <= 1) break;
    const target = Math.ceil(rest / left);
    let at = from, used = 0, line = 0, lineUsed = 0, space = 0, spaceUsed = 0;
    while (at < text.length) {
      const cp = text.codePointAt(at)!, size = bytesOf(cp);
      if (used + size > target) break;
      used += size; at += cp > 0xffff ? 2 : 1;
      if (cp === 10) { line = at; lineUsed = used; } else if (cp === 32 || cp === 9) { space = at; spaceUsed = used; }
    }
    const [end, size] = lineUsed >= 0.8 * target ? [line, lineUsed] : spaceUsed >= 0.8 * target ? [space, spaceUsed] : [at, used];
    pieces.push(encoder.encode(text.slice(from, end)));
    from = end; rest -= size;
  }
  pieces.push(encoder.encode(text.slice(from)));
  return pieces;
}

// The first lines of a text, for the header: as many whole lines as come to at most `bytes`; if the first line is longer,
// as many words, or else as many characters.
export function firstLines(text: string, bytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(text).length <= bytes) return text;
  let used = 0, at = 0, line = 0, space = 0;
  while (at < text.length) {
    const cp = text.codePointAt(at)!, size = bytesOf(cp);
    if (used + size > bytes) break;
    used += size; at += cp > 0xffff ? 2 : 1;
    if (cp === 10) line = at; else if (cp === 32 || cp === 9) space = at;
  }
  const end = line || space || at;
  return text.slice(0, end).replace(/[ \t]+$/, '');
}

const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
const PIECE_SECONDS = 1;

// AAC in ADTS cut between frames into pieces of about a second, each of which a player can take as
// it is. `pieceMs` is the length of every piece but the last, `ms` that of the whole.
// With `aligned`, a piece is as many frames as make 1.024 seconds at a rate in whole kilohertz (a thousandth of the rate,
// 1024 samples to a frame), so that the rungs of one sound, each at a rate of its own, are cut at the same times.
export function soundPieces(adts: Uint8Array, aligned = false): { pieces: Uint8Array[]; pieceMs: number; ms: number } {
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
  if (aligned && rate % 1000 !== 0) throw new Error('Pieces in step need a rate in whole kilohertz.');
  const per = aligned ? rate / 1000 : Math.round((PIECE_SECONDS * rate) / 1024), pieces: Uint8Array[] = [];
  for (let i = 0; i < starts.length; i += per) pieces.push(adts.slice(starts[i], starts[i + per] ?? p));
  const ms = (frames: number) => Math.round((frames * 1024 * 1000) / rate);
  return { pieces, pieceMs: ms(Math.min(per, starts.length)), ms: ms(starts.length) };
}

// The pieces of the rungs of one sound, made to be as many in each: the fewest there are in any, and what is left over in
// the others is joined to their last, which is then a little longer.
export function alignPieces(rungs: Uint8Array[][]): Uint8Array[][] {
  const count = Math.min(...rungs.map(r => r.length));
  return rungs.map(r => (r.length === count ? r : [...r.slice(0, count - 1), join(r.slice(count - 1))]));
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
