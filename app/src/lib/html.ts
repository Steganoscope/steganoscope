// A small, strict part of HTML drawn as text: headings, paragraphs, lists, bold, italic, code and simple tables. Everything
// else is dropped, with what is inside it when it could run, load or ask for something (scripts, styles, frames, forms, svg),
// and no attribute of any tag is ever kept, so that nothing but words and looks comes out. The size, the depth and the number
// of spans are bounded, and the work is a single pass. No React Native imports, so it is tested in Node (test/html.test.ts).
import { HEADING, type Span } from './markup.ts';

export const MAX_HTML = 262_144;
export const MAX_SPANS = 20_000;
export const MAX_DEPTH = 64;
const MAX_LISTS = 16;

// Elements whose content is raw text up to their end tag, and elements whose content is dropped to their end tag.
const RAW = new Set(['script', 'style', 'iframe', 'xmp', 'noembed', 'noframes', 'textarea', 'title', 'plaintext']);
const DROP = new Set(['svg', 'math', 'object', 'template', 'noscript', 'head', 'form', 'select', 'button', 'video', 'audio', 'canvas', 'applet', 'frameset', 'datalist']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'nav', 'aside', 'main', 'blockquote', 'pre', 'ul', 'ol', 'li', 'table', 'tr',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'address', 'details', 'summary', 'fieldset', 'caption']);
const LOOKS: Record<string, Partial<Span>> = {
  b: { bold: true }, strong: { bold: true }, i: { italic: true }, em: { italic: true }, cite: { italic: true }, var: { italic: true },
  code: { mono: true }, kbd: { mono: true }, samp: { mono: true }, tt: { mono: true }, pre: { mono: true },
  h1: { bold: true, accent: true, scale: HEADING }, h2: { bold: true, accent: true, scale: HEADING }, h3: { bold: true, accent: true, scale: HEADING },
  h4: { bold: true, accent: true, scale: HEADING }, h5: { bold: true, accent: true, scale: HEADING }, h6: { bold: true, accent: true, scale: HEADING },
};
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', copy: '©', reg: '®', trade: '™', euro: '€', laquo: '«', raquo: '»', bull: '•' };

function decode(s: string): string {
  return s.includes('&') ? s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z]{2,8});/g, (whole, body: string) => {
    if (body[0] !== '#') return Object.hasOwn(NAMED, body) ? NAMED[body] : whole;
    const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) && !(code >= 0x7f && code <= 0x9f) ? String.fromCodePoint(code) : whole;
  }) : s;
}

export function htmlSpans(html: string): Span[] {
  const src = html.length > MAX_HTML ? html.slice(0, MAX_HTML) : html, n = src.length, out: Span[] = [];
  const stack: { name: string; look: Partial<Span> }[] = [];
  const lists: { ordered: boolean; n: number }[] = [];
  let look: Span = { text: '', bold: false, italic: false, accent: false, scale: 1 };
  let atLine = true, breakNext = false, spaceNext = false, pre = 0, cells = 0, skip: { name: string; depth: number } | null = null, full = false;

  const relook = () => {
    look = { text: '', bold: false, italic: false, accent: false, scale: 1 };
    for (const { look: l } of stack) look = { ...look, ...l, bold: look.bold || !!l.bold, italic: look.italic || !!l.italic, scale: Math.max(look.scale, l.scale ?? 1) };
  };
  const add = (text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.gap === undefined && last.bold === look.bold && last.italic === look.italic && last.accent === look.accent && last.scale === look.scale && !!last.mono === !!look.mono)
      last.text += text;
    else if (out.length >= MAX_SPANS) full = true;
    else out.push({ ...look, text });
  };
  // Text at the start of a line first closes the line that was waiting to end, and a word after a word has its space.
  const line = () => { if (breakNext && !atLine) { add('\n'); atLine = true; } breakNext = false; };
  // The space between two words is in the plain look, not that of the word after it.
  const space = () => { const was = look; look = { ...look, bold: false, italic: false, mono: false }; add(' '); look = was; };
  const put = (text: string) => { line(); if (spaceNext && !atLine) space(); spaceNext = false; add(text); atLine = false; };
  const text = (raw: string) => {
    if (skip) return;
    if (pre) { line(); add(decode(raw)); atLine = raw.endsWith('\n'); return; }
    const collapsed = raw.replace(/[ \t\r\n\f]+/g, ' ');
    if (collapsed.startsWith(' ')) spaceNext = true;
    const body = collapsed.replace(/^ | $/g, '');
    if (body) put(decode(body));
    if (collapsed.endsWith(' ') && body) spaceNext = true;
  };
  const block = () => { breakNext = true; spaceNext = false; };
  const mark = (s: string) => { line(); spaceNext = false; const was = look; look = { ...look, accent: true }; add(s); look = was; atLine = false; };

  const start = (name: string) => {
    if (BLOCK.has(name)) block();
    if (name === 'br') { if (!skip) { add('\n'); atLine = true; breakNext = false; spaceNext = false; } return; }
    if (name === 'ul' || name === 'ol') { if (lists.length < MAX_LISTS) lists.push({ ordered: name === 'ol', n: 0 }); }
    else if (name === 'li') {
      const l = lists[lists.length - 1];
      mark('  '.repeat(Math.max(0, lists.length - 1)) + (l?.ordered ? `${++l.n}.  ` : '•  '));
    } else if (name === 'tr') cells = 0;
    else if (name === 'td' || name === 'th') { if (cells++) mark('  │  '); spaceNext = false; }
    if (name === 'pre') pre++;
    if (LOOKS[name] && stack.length < MAX_DEPTH) { stack.push({ name, look: LOOKS[name] }); relook(); }
  };
  const end = (name: string) => {
    if (BLOCK.has(name)) block();
    if (name === 'ul' || name === 'ol') lists.pop();
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k].name === name) { stack.length = k; relook(); if (name === 'pre' && pre) pre--; break; }
  };

  let i = 0;
  while (i < n && !full) {
    if (src[i] !== '<') {
      const next = src.indexOf('<', i);
      text(src.slice(i, next < 0 ? n : next));
      i = next < 0 ? n : next;
      continue;
    }
    if (src.startsWith('<!--', i)) { const close = src.indexOf('-->', i + 4); i = close < 0 ? n : close + 3; continue; }
    if (src.startsWith('<![CDATA[', i)) { const close = src.indexOf(']]>', i + 9); i = close < 0 ? n : close + 3; continue; }
    const after = src[i + 1] ?? '';
    if (after === '!' || after === '?') { const close = src.indexOf('>', i + 2); i = close < 0 ? n : close + 1; continue; }
    const closing = after === '/', first = src[i + (closing ? 2 : 1)] ?? '';
    if (!/[A-Za-z]/.test(first)) { // a `<` that starts nothing is text
      const next = src.indexOf('<', i + 1);
      text(src.slice(i, next < 0 ? n : next));
      i = next < 0 ? n : next;
      continue;
    }
    const m = /^[A-Za-z][A-Za-z0-9:-]*/.exec(src.slice(i + (closing ? 2 : 1), i + (closing ? 2 : 1) + 40));
    const name = m![0].toLowerCase();
    let j = i + (closing ? 2 : 1) + m![0].length;
    for (; j < n && src[j] !== '>'; j++) { // the attributes are passed over, quotes and all, and never kept
      if (!closing && (src[j] === '"' || src[j] === "'")) { const close = src.indexOf(src[j], j + 1); if (close < 0) { j = n; break; } j = close; }
    }
    if (j >= n) break; // a tag that never ends takes the rest with it
    i = j + 1;
    if (skip) {
      if (name === skip.name) { skip.depth += closing ? -1 : 1; if (skip.depth <= 0) skip = null; }
      continue;
    }
    if (closing) { end(name); continue; }
    if (RAW.has(name)) {
      const close = new RegExp(`</${name}`, 'ig');
      close.lastIndex = i;
      const found = close.exec(src);
      if (!found) break;
      const gt = src.indexOf('>', found.index);
      i = gt < 0 ? n : gt + 1;
      continue;
    }
    if (DROP.has(name)) { skip = { name, depth: 1 }; continue; }
    start(name);
  }
  return out;
}
