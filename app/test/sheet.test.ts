import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheet, sheetSpans, spoken, GAP_MARK } from '../src/lib/sheet.ts';
import { shown } from '../src/lib/markup.ts';
import type { Item } from '../src/lib/receive.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const item = (pieces: (string | undefined)[], total: number, preview = ''): Item => ({
  id: 'x', got: pieces.filter(p => p !== undefined).length, first: 0, latest: 0,
  parts: pieces.map(p => (p === undefined ? undefined : enc(p))),
  header: { name: 't.txt', mime: 'text/plain', segments: pieces.length, width: 0, height: 0, levels: `text:${total}`, wave: new Uint8Array(), content: enc(preview) },
});

test('a text that has all of it is its pieces put together, with no gap', () => {
  assert.deepEqual(sheet(item(['one\n', 'two\n', 'three'], 12)), [{ text: 'one\ntwo\nthree' }]);
});

test('a text that is joined at the start reads from the beginning up to the first piece that is missing, then a gap', () => {
  assert.deepEqual(sheet(item(['one\n', undefined, undefined], 3000)), [{ text: 'one\n' }, { gap: 2000 }]);
});

test('a text that is joined in the middle shows the first lines from the header, a gap, and the pieces that are here', () => {
  const blocks = sheet(item([undefined, undefined, 'middle\n', 'next\n', undefined], 5000, 'Title\nfirst line\n'));
  assert.deepEqual(blocks, [{ text: 'Title\nfirst line\n' }, { gap: 1000 - 17 + 1000 }, { text: 'middle\nnext\n' }, { gap: 1000 }]);
});

test('with no preview, a text joined in the middle begins with the gap', () => {
  assert.deepEqual(sheet(item([undefined, 'b\n', 'c'], 3000)), [{ gap: 1000 }, { text: 'b\nc' }]);
});

test('the preview goes when the first piece comes, and a gap never has a negative size', () => {
  assert.deepEqual(sheet(item(['Title\nfirst line\nmore\n', undefined], 20, 'Title\nfirst line\n')), [{ text: 'Title\nfirst line\nmore\n' }, { gap: 10 }]);
  assert.deepEqual(sheet(item([undefined, 'x'], 20, 'a long preview that is longer than half of it')), [{ text: 'a long preview that is longer than half of it' }, { gap: 0 }, { text: 'x' }]);
});

test('a text without levels is read as it was: what has arrived from the beginning, up to the first gap', () => {
  const plain = item(['one\n', undefined, 'three'], 0);
  plain.header.levels = '';
  assert.deepEqual(sheet(plain), [{ text: 'one\n' }]);
});

test('the spans: each stretch of text is formatted by itself and a gap is one mark that stands for the bytes it covers', () => {
  const spans = sheetSpans(item(['# Title\n', undefined, '- item\n'], 3000));
  assert.ok(spans.some(s => s.text === 'Title' && s.bold));
  const gap = spans.filter(s => s.gap !== undefined);
  assert.equal(gap.length, 1);
  assert.equal(gap[0].text, GAP_MARK);
  assert.equal(gap[0].gap, 1000);
  assert.ok(spans.findIndex(s => s.gap !== undefined) < spans.findIndex(s => s.text === 'item'), 'the gap is in its place, before the item');
});

test('what a screen reader says: the text that is here, in order, and nothing for a gap', () => {
  assert.equal(spoken(item(['one\n', undefined, 'three'], 3000)), 'one\n three');
  assert.equal(spoken(item([undefined, undefined], 3000)), '');
});

const typed = (mime: string, pieces: (string | undefined)[], total = pieces.join('').length): Item => {
  const it = item(pieces, total);
  it.header.mime = mime;
  return it;
};

test('a whole text is drawn the way its type says', () => {
  assert.equal(shown(sheetSpans(typed('text/html', ['<h1>A</h1><p>b</p>']))), 'A\nb');
  assert.equal(shown(sheetSpans(typed('text/x-json', ['{"a":1}']))), '{\n  "a": 1\n}');
  assert.equal(shown(sheetSpans(typed('text/csv', ['name,age\nAda,36\nGrace,45']))), 'name   │  age\nAda    │  36\nGrace  │  45');
  const code = sheetSpans(typed('text/x-python', ['def f(x):\n    return x # c']));
  assert.equal(shown(code), 'def f(x):\n    return x # c');
  assert.ok(code.some(s => s.tone === 'keyword' && s.text === 'def') && code.every(s => s.mono));
  assert.equal(shown(sheetSpans(typed('text/x-unknown', ['# Title\nwords']))), 'Title\nwords', 'a type not known is plain text, its marks drawn');
});

test('html, json and tables wait for the whole text, drawn as they are until it is here; code does not need to', () => {
  const half = sheetSpans(typed('text/html', ['<h1>A</h1>', undefined], 40));
  assert.ok(shown(half).includes('<h1>A</h1>'), 'not read as html while a piece is missing');
  assert.ok(half.some(s => s.gap !== undefined));
  const code = sheetSpans(typed('text/x-javascript', ['const a = 1;\n', undefined], 40));
  assert.ok(code.some(s => s.tone === 'keyword'), 'code is coloured as far as it has come');
});

test('addresses in plain text are links, in code and html they are not', () => {
  const plain = sheetSpans(typed('text/plain', ['see https://example.com/a now']));
  assert.deepEqual(plain.filter(s => s.link).map(s => s.link), ['https://example.com/a']);
  assert.equal(sheetSpans(typed('text/x-javascript', ['// https://example.com/a\nlet a = 1;'])).some(s => s.link), false);
  assert.equal(sheetSpans(typed('text/html', ['<p>https://example.com/a</p>'])).some(s => s.link), false);
});

test('YAML, a settings file and XML are coloured by their drawers, and nothing is lost in drawing them', () => {
  const draw = (mime: string, text: string) => {
    const it = item([text], 1);
    it.header = { ...it.header, mime };
    return sheetSpans(it);
  };
  const yaml = draw('text/x-yaml', 'name: x\nok: true # c');
  assert.equal(shown(yaml), 'name: x\nok: true # c');
  const got = yaml.filter(s => s.tone).map(s => `${s.tone}:${s.text}`);
  for (const want of ['keyword:true', 'comment:# c']) assert.ok(got.includes(want), `${want} in ${got.join(' | ')}`);
  assert.ok(draw('text/x-ini', '[a]\nb = 1').some(s => s.tone === 'keyword' && s.text === '[a]'));
  assert.ok(draw('text/x-toml', '[a]\nb = 1').some(s => s.tone === 'number'));
  assert.ok(draw('text/x-xml', '<a b="1"/>').some(s => s.tone === 'string'));
});
