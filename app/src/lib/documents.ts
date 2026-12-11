// Documents (PDF, DOC, DOCX): the file is broadcast whole and unchanged, and saving gives back exactly that file. A PDF can
// be drawn only from a whole file (its index is at the end), so while it arrives the sender also sends small pictures of its
// first pages, which come first and are drawn only until the real pages can be (docs/protocol.md, Documents). The header's
// `levels` is `doc:` the number of pictures and the number of pages; the segments are the pictures in page order, then the
// pieces of the file. No React Native imports, so it is tested in Node (test/documents.test.ts).
import type { Parcel } from './engine.ts';
import type { Item } from './receive.ts';
import { chunks, join } from './segments.ts';

export const PDF = 'application/pdf', DOC = 'application/msword', DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ENDINGS: Record<string, string> = { [PDF]: 'pdf', [DOC]: 'doc', [DOCX]: 'docx' };
const BY_EXTENSION: Record<string, string> = { pdf: PDF, doc: DOC, docx: DOCX };
const ALIASES: Record<string, string> = { 'application/x-pdf': PDF, 'application/vnd.ms-word': DOC };
const VAGUE = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

// How many pages are pictured, and the most bytes a picture of a page may have; the most pages a header may claim; and the
// largest file handed to the renderer for drawing.
export const PREVIEW_PAGES = 10, MAX_PREVIEW_BYTES = 24 * 1024, MAX_PAGES = 99_999, MAX_RENDER_BYTES = 64 * 1024 * 1024;

// The long side of the picture of a page, in pixels: measured on a text document, about 2.7 KB a page as WebP at this size, where 200 pixels was 7.6 KB.
export const PAGE_SIDE = 120;

export const isDocument = (mime: string) => Object.hasOwn(ENDINGS, mime);

// The type of a document, from the type it came with or, when that says too little, from its name; null for a file that is not one.
export function documentMime(name: string, mime: string): string | null {
  const type = mime.split(';')[0].trim().toLowerCase(), known = ALIASES[type] ?? type;
  if (isDocument(known)) return known;
  if (!VAGUE.has(type)) return null;
  const base = name.slice(name.lastIndexOf('/') + 1), dot = base.lastIndexOf('.');
  return dot >= 0 ? BY_EXTENSION[base.slice(dot + 1).toLowerCase()] ?? null : null;
}

export const levelsOfDoc = (previews: number, pages: number) => `doc:${previews}:${pages}`;

export type Doc = { previews: number; pages: number; chunks: number };

// How a received document is cut, or null if the header does not say so as the format does. The pictures are the first
// segments and at least one piece of the file follows them.
export function docOf(item: Item): Doc | null {
  const { mime, levels } = item.header, segments = item.parts.length;
  if (!isDocument(mime)) return null;
  if (!levels) return { previews: 0, pages: 0, chunks: segments };
  const m = /^doc:([1-9]|10):([1-9][0-9]{0,4})$/.exec(levels);
  if (!m) return null;
  const previews = Number(m[1]), pages = Number(m[2]);
  if (pages < previews || pages > MAX_PAGES || segments <= previews) return null;
  return { previews, pages, chunks: segments - previews };
}

// The parcel to broadcast: `pictures` are small pictures of the first pages (as many as are given, in page order, up to
// PREVIEW_PAGES, ending at the first that is empty or too big), `pages` how many pages the document has.
export function documentParcel(name: string, mime: string, file: Uint8Array, pictures: Uint8Array[], pages: number): Parcel {
  if (!file.length) throw new Error(`${name} is empty.`);
  const shown: Uint8Array[] = [];
  for (const p of pictures.slice(0, PREVIEW_PAGES)) { if (!p.length || p.length > MAX_PREVIEW_BYTES) break; shown.push(p); }
  const levels = shown.length ? levelsOfDoc(shown.length, Math.min(MAX_PAGES, Math.max(pages, shown.length))) : '';
  return { name, mime, width: 0, height: 0, levels, wave: new Uint8Array(0), preview: new Uint8Array(0), segments: [...shown, ...chunks(file)], order: [] };
}

// The pictures of the first pages, each one when it is here.
export const previewsOf = (item: Item): (Uint8Array | undefined)[] => {
  const d = docOf(item);
  return d ? item.parts.slice(0, d.previews) : [];
};

const filePieces = (item: Item) => { const d = docOf(item); return d ? item.parts.slice(d.previews) : []; };

// How much of the file is here, from 0 to 1.
export const fileProgress = (item: Item) => { const p = filePieces(item); return p.length ? p.filter(Boolean).length / p.length : 0; };

// Whether all of the file is here: the one thing a document needs before it is saved or drawn from.
export const canSave = (item: Item) => { const p = filePieces(item); return p.length > 0 && p.every(Boolean); };

// The file as it was sent, or null until all of it is here.
export const fileBytes = (item: Item): Uint8Array | null => (canSave(item) ? join(filePieces(item) as Uint8Array[]) : null);

// Whether bytes are a PDF that is whole as far as can be seen without reading it: it starts as one and its last kilobyte holds the end
// marker. This and a size limit are what is asked before the system's renderer is given a received file.
export function looksLikePdf(bytes: Uint8Array): boolean {
  if (bytes.length < 32 || bytes.length > MAX_RENDER_BYTES) return false;
  if (!has(bytes, 0, START)) return false;
  for (let at = Math.max(0, bytes.length - 1024); at + END.length <= bytes.length; at++) if (has(bytes, at, END)) return true;
  return false;
}

// Compared as bytes: the engine on the phone decodes UTF-8 only, so the text is never decoded.
const ascii = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0));
const START = ascii('%PDF-'), END = ascii('%%EOF');
const has = (bytes: Uint8Array, at: number, mark: Uint8Array) => mark.every((b, i) => bytes[at + i] === b);

// The name a received document is saved under: the sender's, kept to letters, digits and a few signs, with the ending its type has.
export function documentFileName(name: string, mime: string): string {
  const base = name.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 40).trim() || 'document';
  return `${base}.${ENDINGS[mime] ?? 'pdf'}`;
}

// ---- Pages ----------------------------------------------------------------------------------------

// A document of more pages than this is shown with a count (3 / 40) and no dots.
export const MAX_DOTS = 12;

// How many pages there are to turn: what the renderer found in the whole file, else what the header says (none for a file with no pictures).
export const pagesOf = (item: Item, rendered: number): number => (canSave(item) && rendered > 0 ? Math.min(rendered, MAX_PAGES) : docOf(item)?.pages ?? 0);

// One dot for each page: 'here' for a page that can be drawn, 'missing' for one that cannot yet, or null for a document of too many pages.
export function dotsOf(item: Item, rendered: number): ('here' | 'missing')[] | null {
  const pages = pagesOf(item, rendered);
  if (pages > MAX_DOTS) return null;
  const whole = canSave(item) && rendered > 0, d = docOf(item);
  return Array.from({ length: pages }, (_, i) => (whole || (d && i < d.previews && item.parts[i]) ? 'here' : 'missing'));
}

// The page after turning `step` pages from `page`, kept within the `count` pages there are.
export const turned = (page: number, step: number, count: number) => (count <= 0 ? 0 : Math.max(0, Math.min(count - 1, page + step)));

// What a finger moving `dx` across a code `side` wide turns: to the next page for a move to the left of at least 15 % of the width, to the
// one before for a move to the right, nothing for less.
export const swipeStep = (dx: number, side: number) => (side <= 0 || Math.abs(dx) < 0.15 * side ? 0 : dx < 0 ? 1 : -1);

// The type a saved document is handed to the share menu as.
export const UTI: Record<string, string> = { [PDF]: 'com.adobe.pdf', [DOC]: 'com.microsoft.word.doc', [DOCX]: 'org.openxmlformats.wordprocessingml.document' };
