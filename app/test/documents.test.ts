import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canSave, docOf, documentFileName, documentMime, documentParcel, fileBytes, fileProgress, isDocument, levelsOfDoc, looksLikePdf,
  MAX_PREVIEW_BYTES, MAX_RENDER_BYTES, PREVIEW_PAGES, previewsOf,
} from '../src/lib/documents.ts';
import type { Item } from '../src/lib/receive.ts';

const PDF = 'application/pdf', DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', DOC = 'application/msword';
const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill);

const item = (mime: string, levels: string, have: boolean[], segments = have.length): Item => ({
  id: 'x', header: { name: 'a.pdf', mime, segments, width: 0, height: 0, levels, wave: new Uint8Array(), content: new Uint8Array(), sender: new Uint8Array(), key: new Uint8Array(), certificate: new Uint8Array() },
  parts: have.map((h, i) => (h ? new Uint8Array([i + 1]) : undefined)), got: have.filter(Boolean).length, first: 0, latest: 0,
});

test('which files are documents, by the type they come with or, when that says too little, by their name', () => {
  assert.equal(documentMime('report.pdf', PDF), PDF);
  assert.equal(documentMime('report.pdf', 'application/octet-stream'), PDF);
  assert.equal(documentMime('REPORT.PDF', ''), PDF);
  assert.equal(documentMime('letter.docx', 'application/octet-stream'), DOCX);
  assert.equal(documentMime('letter.doc', 'binary/octet-stream'), DOC);
  assert.equal(documentMime('letter', DOCX), DOCX);
  assert.equal(documentMime('notes.txt', 'application/octet-stream'), null, 'a name decides only among types that say too little');
  assert.equal(documentMime('photo.pdf', 'image/png'), null, 'a type that says what it is wins over the name');
  assert.equal(isDocument(PDF) && isDocument(DOC) && isDocument(DOCX), true);
  assert.equal(isDocument('text/plain') || isDocument('image/png') || isDocument('application/zip'), false);
});

test('the levels of a document say how many page pictures go before the file, and how many pages it has', () => {
  assert.equal(levelsOfDoc(6, 6), 'doc:6:6');
  assert.equal(levelsOfDoc(10, 120), 'doc:10:120');
  assert.deepEqual(docOf(item(PDF, 'doc:3:5', [true, true, true, false, false, false, false], 7)), { previews: 3, pages: 5, chunks: 4 });
  assert.deepEqual(docOf(item(DOCX, '', [false, false])), { previews: 0, pages: 0, chunks: 2 }, 'a document with no page pictures is only a file');
});

test('what the receiver reads of the levels is bounded', () => {
  const have = (n: number) => new Array(n).fill(false);
  for (const bad of ['doc:3', 'doc:3:', 'doc::5', 'doc:3:5:1', 'doc:-1:5', 'doc:a:5', 'doc:11:20', 'doc:3:2', 'doc:0:5', 'doc:3:100001', 'doc:03:5', 'kbps:8,16', 'text:100', '320x240x160'])
    assert.equal(docOf(item(PDF, bad, have(10))), null, bad);
  assert.equal(docOf(item(PDF, 'doc:3:5', have(3))), null, 'the file must have at least one piece after the pictures');
  assert.equal(docOf(item(PDF, 'doc:3:5', have(4)))?.chunks, 1);
  assert.equal(docOf(item('image/webp', 'doc:3:5', have(10))), null, 'only a document has the levels of one');
  assert.equal(docOf(item(PDF, 'doc:10:10', have(11)))?.previews, PREVIEW_PAGES);
});

test('the parcel: the page pictures first in page order, then the file whole and unchanged', () => {
  const file = bytes(20000, 9), pages = [bytes(900, 1), bytes(800, 2), bytes(700, 3)];
  const p = documentParcel('report.pdf', PDF, file, pages, 3);
  assert.equal(p.mime, PDF);
  assert.equal(p.name, 'report.pdf');
  assert.equal(p.levels, 'doc:3:3');
  assert.deepEqual(p.order, [], 'each piece once, in order');
  assert.deepEqual(p.segments.slice(0, 3), pages);
  const rest = p.segments.slice(3), joined = new Uint8Array(rest.reduce((n, s) => n + s.length, 0));
  let at = 0; for (const s of rest) { joined.set(s, at); at += s.length; }
  assert.deepEqual(joined, file, 'the file is sent as it is');
  assert.equal(p.preview.length, 0);
});

test('a document with no page pictures has no levels, and its pieces are the file', () => {
  const file = bytes(30000), p = documentParcel('letter.docx', DOCX, file, [], 0);
  assert.equal(p.levels, '');
  assert.equal(p.segments.length, 4);
  assert.equal(p.segments.reduce((n, s) => n + s.length, 0), 30000);
});

test('at most the first pages are pictured, and a picture that is too big ends the run of pictures', () => {
  const many = Array.from({ length: 14 }, () => bytes(500));
  const p = documentParcel('big.pdf', PDF, bytes(100), many, 40);
  assert.equal(p.levels, 'doc:10:40');
  assert.equal(p.segments.length, 11);
  const cut = documentParcel('big.pdf', PDF, bytes(100), [bytes(500), bytes(MAX_PREVIEW_BYTES + 1), bytes(500)], 3);
  assert.equal(cut.levels, 'doc:1:3', 'pictures stay in page order, so none follows a missing one');
  const none = documentParcel('big.pdf', PDF, bytes(100), [bytes(MAX_PREVIEW_BYTES + 1)], 1);
  assert.equal(none.levels, '');
});

test('the file travels whole, even an empty page list; an empty file is refused', () => {
  assert.throws(() => documentParcel('a.pdf', PDF, new Uint8Array(0), [], 0), /empty/);
});

test('Save waits for the file, not for the pictures, and shows how much of the file is here', () => {
  const some = item(PDF, 'doc:2:4', [true, true, true, false, true, false]);
  assert.equal(canSave(some), false);
  assert.equal(fileProgress(some), 0.5);
  assert.equal(fileBytes(some), null, 'a file that is not whole is never handed over');
  const pictures = item(PDF, 'doc:2:4', [true, true, false, false]);
  assert.equal(canSave(pictures), false, 'every picture here and no piece of the file');
  const whole = item(PDF, 'doc:2:4', [false, false, true, true, true]);
  assert.equal(canSave(whole), true, 'the pictures need not all be here');
  assert.equal(fileProgress(whole), 1);
  assert.deepEqual([...fileBytes(whole)!], [3, 4, 5]);
  assert.equal(canSave(item(DOCX, '', [true, false])), false);
  assert.equal(canSave(item(DOCX, '', [true, true])), true);
});

test('the page pictures that have arrived, by page', () => {
  const some = item(PDF, 'doc:3:9', [true, false, true, true, false]);
  const pics = previewsOf(some);
  assert.equal(pics.length, 3);
  assert.deepEqual(pics.map(p => !!p), [true, false, true]);
  assert.deepEqual(previewsOf(item(DOCX, '', [true])), []);
});

test('only a PDF that looks whole is handed to the page renderer', () => {
  const pdf = (head: string, tail: string, size = 2000) => { const b = new Uint8Array(size).fill(32); b.set(new TextEncoder().encode(head)); b.set(new TextEncoder().encode(tail), size - tail.length); return b; };
  assert.equal(looksLikePdf(pdf('%PDF-1.7\n', '%%EOF\n')), true);
  assert.equal(looksLikePdf(pdf('%PDF-1.4\n', '%%EOF')), true);
  assert.equal(looksLikePdf(pdf('%PDF-1.7\n', 'startxref\n12\n')), false, 'no end marker');
  assert.equal(looksLikePdf(pdf('PK\x03\x04', '%%EOF')), false, 'not a PDF at the start');
  assert.equal(looksLikePdf(pdf('%PDF-1.7\n', '%%EOF', 10)), false, 'too short');
  assert.equal(looksLikePdf(new Uint8Array(MAX_RENDER_BYTES + 1)), false, 'larger than the renderer is given');
});

test('the name a document is saved under comes from the sender and stays a plain name with the right ending', () => {
  assert.equal(documentFileName('Quarterly report.pdf', PDF), 'Quarterly report.pdf');
  assert.equal(documentFileName('../../etc/passwd', PDF), 'etc passwd.pdf');
  assert.equal(documentFileName('letter.txt', DOCX), 'letter.docx');
  assert.equal(documentFileName('', DOC), 'document.doc');
  assert.equal(documentFileName('x'.repeat(200) + '.pdf', PDF).length, 44);
  assert.equal(documentFileName('..', PDF), 'document.pdf');
});

test('turning pages stays within the document, by arrows or by a swipe across the code', async () => {
  const { turned, swipeStep } = await import('../src/lib/documents.ts');
  assert.equal(turned(0, 1, 6), 1);
  assert.equal(turned(5, 1, 6), 5, 'no page after the last');
  assert.equal(turned(0, -1, 6), 0, 'no page before the first');
  assert.equal(turned(3, 1, 0), 0, 'a document with no pages is at its start');
  assert.equal(turned(9, 0, 4), 3, 'a page that is out of range comes back into it');
  assert.equal(swipeStep(-120, 400), 1, 'a swipe to the left turns to the next page');
  assert.equal(swipeStep(120, 400), -1);
  assert.equal(swipeStep(30, 400), 0, 'a short move turns nothing');
  assert.equal(swipeStep(-500, 0), 0, 'a code with no size turns nothing');
});

test('the dots: a page that is here, a page that is not, none for a long document', async () => {
  const { dotsOf, pagesOf, MAX_DOTS } = await import('../src/lib/documents.ts');
  const arriving = item(PDF, 'doc:2:5', [true, false, false, false]);
  assert.deepEqual(dotsOf(arriving, 0), ['here', 'missing', 'missing', 'missing', 'missing'], 'pictures of the first pages, and no page after them yet');
  assert.equal(pagesOf(arriving, 0), 5);
  const whole = item(PDF, 'doc:2:5', [true, true, true]);
  assert.deepEqual(dotsOf(whole, 5), ['here', 'here', 'here', 'here', 'here'], 'drawn from the file once it is whole');
  assert.equal(pagesOf(whole, 7), 7, 'the renderer knows how many pages the file has');
  const long = item(PDF, 'doc:10:80', [true, true, false, false, false, false, false, false, false, false, false]);
  assert.equal(dotsOf(long, 0), null, 'too many pages for dots');
  assert.equal(MAX_DOTS, 12);
  assert.equal(pagesOf(item(DOCX, '', [true, false]), 0), 0, 'a Word file has no pages to turn');
  assert.deepEqual(dotsOf(item(DOCX, '', [true]), 0), []);
});

test('the page pictures are small: a long side of 120 pixels, so a page costs a few kilobytes', async () => {
  const { PAGE_SIDE } = await import('../src/lib/documents.ts');
  assert.equal(PAGE_SIDE, 120);
  assert.ok(PAGE_SIDE * PREVIEW_PAGES <= 1200);
});

// The phone's JavaScript engine decodes UTF-8 only; Node knows more, so a label other than UTF-8 passes here and fails there.
test('a PDF is told apart where TextDecoder knows only UTF-8', () => {
  const real = globalThis.TextDecoder;
  globalThis.TextDecoder = class {
    constructor(label = 'utf-8') { if (!/^utf-?8$/i.test(label)) throw new RangeError(`Unknown encoding: ${label}`); this.inner = new real(); }
    decode(bytes?: Uint8Array) { return this.inner.decode(bytes); }
  } as unknown as typeof TextDecoder;
  try {
    const pdf = (head: string, tail: string) => { const b = new Uint8Array(2000).fill(32); b.set(new TextEncoder().encode(head)); b.set(new TextEncoder().encode(tail), 2000 - tail.length); return b; };
    assert.equal(looksLikePdf(pdf('%PDF-1.7\n', '%%EOF\n')), true);
    assert.equal(looksLikePdf(pdf('%PDF-1.7\n', 'startxref\n12\n')), false, 'no end marker');
    assert.equal(looksLikePdf(pdf('PK\x03\x04', '%%EOF')), false, 'not a PDF at the start');
  } finally {
    globalThis.TextDecoder = real;
  }
});
