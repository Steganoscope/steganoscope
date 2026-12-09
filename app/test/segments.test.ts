import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunks, isMovingWebp, join, soundPieces, stripHeight, textParcel, wrapLines, FITS_LINES, PIECE_LINES } from '../src/lib/segments.ts';

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => i % 251);

test('chunks cover everything, and nothing is one empty chunk', () => {
  assert.deepEqual(join(chunks(bytes(20000))), bytes(20000));
  assert.deepEqual(chunks(bytes(20000)).map(c => c.length), [8192, 8192, 3616]);
  assert.equal(chunks(bytes(0)).length, 1);
});

const encode = (s: string) => new TextEncoder().encode(s);
const strict = new TextDecoder('utf-8', { fatal: true });

test('lines are wrapped at spaces, cut in words that are too long, and say where they begin', () => {
  const lines = wrapLines('See you at noon, at the old mill by the river. Bring a hat');
  assert.deepEqual(lines.map(l => l.text), ['See you at noon, at', 'the old mill by the', 'river. Bring a hat']);
  assert.deepEqual(lines.map(l => l.start), [0, 20, 40]);
  assert.deepEqual(wrapLines('a\n\nb\n').map(l => l.text), ['a', '', 'b']);
  assert.deepEqual(wrapLines('').map(l => l.text), ['']);
  assert.deepEqual(wrapLines('x'.repeat(50)).map(l => l.text), ['x'.repeat(21), 'x'.repeat(21), 'x'.repeat(8)]);
  assert.deepEqual(wrapLines('字'.repeat(12)).map(l => l.text), ['字'.repeat(10), '字'.repeat(2)]);
  assert.deepEqual(wrapLines('go ' + 'y'.repeat(25) + ' on').map(l => l.text), ['go', 'y'.repeat(21), 'yyyy on']);
});

test('a short text is sent whole, a long one in pieces of the same number of lines', () => {
  const short = textParcel('See you at noon');
  assert.deepEqual([short.segments.length, short.lines, short.per], [1, 0, 0]);
  const six = Array.from({ length: FITS_LINES }, () => 'word '.repeat(4).trim()).join('\n');
  assert.equal(textParcel(six).per, 0);
  const long = Array.from({ length: 40 }, (_, i) => `line ${i} of the text`).join('\n'), made = textParcel(long);
  assert.deepEqual([made.lines, made.per, made.segments.length], [40, PIECE_LINES, 3]);
  assert.equal(made.segments.map(p => strict.decode(p)).join(''), long);
});

// What the receiver does with each piece it gets, on its own, has to give the sender's lines again.
test('every piece, laid out alone, gives the lines of the whole', () => {
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const bits = ['hello', 'a', 'to', 'world', 'x'.repeat(30), 'y'.repeat(21), ' ', '  ', '\n', '\n\n', '字字字', '🦊', 'café', 'ünï', '\t', ' \n '];
  for (let round = 0; round < 300; round++) {
    const text = Array.from({ length: 20 + Math.floor(random() * 200) }, () => bits[Math.floor(random() * bits.length)] + (random() < 0.6 ? ' ' : '')).join('');
    const whole = wrapLines(text).map(l => l.text), { segments, per, lines } = textParcel(text);
    assert.equal(strict.decode(join(segments)), text);
    if (!per) { assert.ok(whole.length <= FITS_LINES); continue; }
    assert.equal(lines, whole.length);
    const again = segments.flatMap(p => wrapLines(strict.decode(p)).map(l => l.text));
    assert.deepEqual(again, whole, JSON.stringify(text));
    segments.forEach((p, i) => assert.equal(wrapLines(strict.decode(p)).length, Math.min(per, lines - i * per)));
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
