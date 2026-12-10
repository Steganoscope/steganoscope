import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignPieces, chunks, firstLines, isMovingWebp, join, soundPieces, stripHeight, textPieces, TEXT_PIECE, TEXT_WHOLE } from '../src/lib/segments.ts';

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => i % 251);

test('chunks cover everything, and nothing is one empty chunk', () => {
  assert.deepEqual(join(chunks(bytes(20000))), bytes(20000));
  assert.deepEqual(chunks(bytes(20000)).map(c => c.length), [8192, 8192, 3616]);
  assert.equal(chunks(bytes(0)).length, 1);
});

const encode = (s: string) => new TextEncoder().encode(s);
const strict = new TextDecoder('utf-8', { fatal: true });

test('a text that fits a header is sent whole', () => {
  assert.deepEqual(textPieces('See you at noon').map(p => strict.decode(p)), ['See you at noon']);
  assert.equal(textPieces('').length, 1);
  assert.equal(textPieces('x'.repeat(TEXT_WHOLE)).length, 1);
  assert.equal(textPieces('x'.repeat(TEXT_WHOLE + 1)).length, 2);
});

test('a longer one is cut by size into even pieces of about a code, at the end of a line where it can be', () => {
  const text = Array.from({ length: 700 }, (_, i) => `line ${i} of the text`).join('\n');
  const pieces = textPieces(text), sizes = pieces.map(p => p.length);
  assert.equal(strict.decode(join(pieces)), text);
  assert.equal(pieces.length, Math.ceil(encode(text).length / TEXT_PIECE));
  assert.ok(Math.max(...sizes) <= TEXT_PIECE, `${sizes}`);
  assert.ok(Math.min(...sizes) >= 0.8 * Math.max(...sizes), `no stub: ${sizes}`);
  pieces.slice(0, -1).forEach(p => assert.equal(strict.decode(p).at(-1), '\n'));
});

test('with no line to cut at it is cut at a space, and with no space, between letters', () => {
  const words = Array.from({ length: 1500 }, (_, i) => `w${i}`).join(' '), spaced = textPieces(words);
  assert.equal(strict.decode(join(spaced)), words);
  spaced.slice(0, -1).forEach(p => assert.match(strict.decode(p), /\s$/));
  assert.ok(Math.max(...spaced.map(p => p.length)) <= TEXT_PIECE);
  const run = '字'.repeat(3000), solid = textPieces(run); // three bytes each
  assert.equal(strict.decode(join(solid)), run);
  assert.ok(solid.length >= 3 && Math.max(...solid.map(p => p.length)) <= TEXT_PIECE);
});

test('whatever the text, the pieces are whole characters that put together are it, none over a code', () => {
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const bits = ['hello', 'a', 'to', 'world', 'x'.repeat(30), ' ', '  ', '\n', '\n\n', '字字字', '🦊', 'café', 'ünï', '\t', ' \n '];
  for (let round = 0; round < 200; round++) {
    const text = Array.from({ length: 500 + Math.floor(random() * 3000) }, () => bits[Math.floor(random() * bits.length)] + (random() < 0.6 ? ' ' : '')).join('');
    const pieces = textPieces(text);
    assert.equal(strict.decode(join(pieces)), text);
    if (pieces.length > 1) for (const p of pieces) assert.ok(p.length <= TEXT_PIECE, `${p.length}`);
  }
});

// An ADTS frame of `length` bytes at 44.1 kHz, mono.
const frame = (length: number) => {
  const f = new Uint8Array(length);
  f.set([0xff, 0xf1, (1 << 6) | (4 << 2), (1 << 6) | (length >> 11), (length >> 3) & 255, ((length & 7) << 5) | 31, 0xfc]);
  return f;
};

test('sound is cut between frames into pieces of about a second', () => {
  const all = join(Array.from({ length: 200 }, (_, i) => frame(90 + (i % 20))));
  const { pieces, pieceMs, ms } = soundPieces(all);
  assert.equal(pieces.length, 5);
  assert.deepEqual(join(pieces), all);
  assert.ok(pieces.every(p => p[0] === 0xff && p[1] === 0xf1));
  assert.equal(pieceMs, Math.round((43 * 1024 * 1000) / 44100));
  assert.equal(ms, Math.round((200 * 1024 * 1000) / 44100));
  assert.throws(() => soundPieces(new Uint8Array(100)), /no sound/);
});

test('strips are of even height: the last is rarely a stub, and there are neither too few nor too many', () => {
  let stubs = 0, heights = 0;
  for (let height = 480; height <= 1700; height++) {
    const strip = stripHeight(height), count = Math.ceil(height / strip), last = height - (count - 1) * strip;
    assert.equal(strip % 16, 0, `${height}: strips keep to the 16 rows of the codec`);
    assert.ok(count >= 8 && count <= 24, `${height}: ${count} strips`);
    assert.ok(last >= 0.15 * strip, `${height}: the last strip is ${last} rows of ${strip}`);
    if (last < 0.6 * strip) stubs++;
    heights++;
  }
  assert.ok(stubs / heights < 0.1, `${stubs} of ${heights} heights end in a short strip`);
});

test('strips and moving pictures', () => {
  assert.equal(stripHeight(1200), 80);
  assert.equal(stripHeight(100), 32);
  assert.equal(stripHeight(1600), 160, 'ten whole strips rather than fifteen with a stub of 32 rows at the end');
  const webp = new Uint8Array(30);
  webp.set(new TextEncoder().encode('RIFF....WEBPVP8X'));
  assert.ok(!isMovingWebp(webp));
  webp[20] = 2;
  assert.ok(isMovingWebp(webp));
});

test('the first lines of a text, for the header: whole lines up to a size, or a word or a character if a line is longer', () => {
  const size = (t: string) => new TextEncoder().encode(t).length;
  assert.equal(firstLines('Title\nfirst line\nsecond line\n', 20), 'Title\nfirst line\n');
  assert.equal(firstLines('short', 100), 'short');
  assert.equal(firstLines('one two three four', 9), 'one two');
  assert.equal(firstLines('abcdefghij', 4), 'abcd');
  const long = 'é'.repeat(500);
  assert.ok(size(firstLines(long, 101)) <= 101 && size(firstLines(long, 101)) >= 100, 'cut between characters');
  assert.equal(firstLines('', 10), '');
});

// An ADTS frame at the rate of index `rate` in the table of the format (5: 32 kHz, 6: 24 kHz, 11: 8 kHz).
const frameAt = (rate: number, length = 60) => {
  const f = frame(length);
  f[2] = (1 << 6) | (rate << 2);
  return f;
};

test('sound for rungs is cut into pieces of exactly 1.024 seconds, whatever the rung', () => {
  for (const [index, rate] of [[11, 8000], [6, 24000], [5, 32000]]) {
    const per = rate / 1000, all = join(Array.from({ length: per * 5 + 3 }, () => frameAt(index)));
    const { pieces, pieceMs } = soundPieces(all, true);
    assert.equal(pieces.length, 6, `${rate} Hz`);
    assert.equal(pieceMs, 1024, `${rate} Hz`);
    assert.deepEqual(join(pieces), all);
  }
  assert.throws(() => soundPieces(join(Array.from({ length: 100 }, () => frame(90))), true), /whole kilohertz/);
});

test('the rungs of a sound have the same number of pieces: the tail of a longer one is joined to its last', () => {
  const piece = (n: number) => new Uint8Array(n).fill(n);
  const out = alignPieces([[piece(1), piece(2), piece(3)], [piece(4), piece(5), piece(6)], [piece(7), piece(8), piece(9), piece(10)]]);
  assert.deepEqual(out.map(r => r.length), [3, 3, 3]);
  assert.deepEqual(join(out[2]), join([piece(7), piece(8), piece(9), piece(10)]));
  assert.equal(out[2][2].length, 9 + 10);
  assert.deepEqual(out[0].map(p => p.length), [1, 2, 3]);
  assert.deepEqual(alignPieces([]), []);
});
