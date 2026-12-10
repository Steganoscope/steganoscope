// A long text as the receiver lays it out: the pieces that have arrived, wherever they are in the text, the first lines
// from the header where the beginning has not come yet, and a gap where a piece is missing. No React Native imports,
// so it is tested in Node (test/sheet.test.ts).
import { markup, type Span } from './markup.ts';
import type { Item } from './receive.ts';

// A stretch of text, or a gap standing for that many bytes of text that has not arrived.
export type Block = { text: string } | { gap: number };

// The one character that stands for a gap in the text that is laid out (the object replacement character, which
// is what a placeholder takes in a paragraph).
export const GAP_MARK = '\uFFFC';

const decoder = new TextDecoder();

// The bytes of the whole text, which the header of a text in pieces says: `text:` and the number.
export function totalOf(levels: string): number {
  const m = /^text:([0-9]{1,9})$/.exec(levels);
  return m ? Number(m[1]) : 0;
}

export function sheet(item: Item): Block[] {
  const { parts, header } = item, total = totalOf(header.levels);
  if (!total) { // from the beginning up to the first gap, as a text without levels always was
    const gap = parts.findIndex(p => !p);
    const text = decoder.decode(new Uint8Array((gap < 0 ? parts : parts.slice(0, gap)).flatMap(p => [...(p as Uint8Array)])));
    return text ? [{ text }] : [];
  }
  const each = total / parts.length, blocks: Block[] = [];
  let text = '', missing = 0;
  const closeText = () => { if (text) blocks.push({ text }); text = ''; };
  const closeGap = () => { if (missing) blocks.push({ gap: Math.round(missing) }); missing = 0; };
  parts.forEach((part, i) => {
    if (part) { closeGap(); text += decoder.decode(part); return; }
    if (!missing && i === 0 && header.content.length) { // the first lines come with the header
      closeText();
      blocks.push({ text: decoder.decode(header.content) });
      missing = Math.max(0, each - header.content.length) || 0.0001;
      return;
    }
    if (!missing) closeText();
    missing += each;
  });
  closeText();
  if (missing) blocks.push({ gap: Math.round(missing) });
  return blocks;
}

// The spans to lay out: each stretch formatted by itself, and a gap one span that holds the mark.
export function sheetSpans(item: Item): Span[] {
  const spans: Span[] = [];
  for (const b of sheet(item)) {
    if ('gap' in b) {
      if (spans.length) spans.push({ text: '\n', bold: false, italic: false, accent: false, scale: 1 });
      spans.push({ text: GAP_MARK, bold: false, italic: false, accent: false, scale: 1, gap: b.gap });
      spans.push({ text: '\n', bold: false, italic: false, accent: false, scale: 1 });
    } else {
      const more = markup(b.text);
      if (spans.length && more.length && spans[spans.length - 1].text !== '\n') spans.push({ text: '\n', bold: false, italic: false, accent: false, scale: 1 });
      spans.push(...more);
    }
  }
  return spans;
}

// What a screen reader says: the text that is here, in order.
export const spoken = (item: Item) => sheet(item).flatMap(b => ('text' in b ? [b.text] : [])).join(' ');
