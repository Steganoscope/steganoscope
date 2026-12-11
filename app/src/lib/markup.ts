// A few marks that make a text easier to read, and nothing else: `#` for a heading, `-` or `*` for a list item,
// `**bold**` and `*italic*` on one line, a blank line between paragraphs. What is not one of them is shown as it is.
// Code between triple backticks, and on a line between single ones, is set in a fixed width, its words told apart by the language
// named or guessed. The text is cut into spans, each with the look it is drawn in. No React Native imports, so it is tested in Node
// (test/markup.test.ts).
import { guessLang } from './detect.ts';
import { highlight, prettyJson, type Lang } from './highlight.ts';

// `gap`, when there is one, says the span stands for that many bytes of text that has not arrived. `mono` is set in a fixed
// width (code); `tone` is the colour of a word of code; `link` is the address of a link (lib/links.ts), which is only ever
// drawn and offered, never followed by itself.
export type Tone = 'keyword' | 'string' | 'comment' | 'number';
export type Span = { text: string; bold: boolean; italic: boolean; accent: boolean; scale: number; gap?: number; mono?: boolean; tone?: Tone; link?: string };

export const GAP = 0.4;      // the height of the blank line between paragraphs, against a line of text
export const HEADING = 1.25; // the size of a heading, against the text

const span = (text: string, scale = 1, look: Partial<Span> = {}): Span => ({ text, bold: false, italic: false, accent: false, scale, ...look });

// A line cut where its marks pair up: `**` and `*` open before a letter and close after one.
function inline(line: string, scale: number, look: Partial<Span>): Span[] {
  const out: Span[] = [];
  let plain = '', i = 0;
  const flush = () => { if (plain) out.push(span(plain, scale, look)); plain = ''; };
  const closing = (mark: string, from: number) => {
    for (let j = line.indexOf(mark, from); j >= 0; j = line.indexOf(mark, j + 1))
      if (j > from && line[j - 1] !== ' ' && (mark === '**' || line[j + 1] !== '*')) return j;
    return -1;
  };
  while (i < line.length) {
    if (line[i] === '`') {
      const j = line.indexOf('`', i + 1);
      if (j > i + 1) { flush(); out.push(span(line.slice(i + 1, j), scale, { ...look, mono: true })); i = j + 1; continue; }
    }
    const next = line[i + (line.startsWith('**', i) ? 2 : 1)];
    if (line.startsWith('**', i) && next !== undefined && next !== ' ') {
      const j = closing('**', i + 2);
      if (j >= 0) { flush(); out.push(span(line.slice(i + 2, j), scale, { ...look, bold: true })); i = j + 2; continue; }
      plain += '**'; i += 2; continue;
    }
    if (line[i] === '*' && !line.startsWith('**', i) && next !== undefined && next !== ' ' && next !== '*') {
      const j = closing('*', i + 1);
      if (j >= 0) { flush(); out.push(span(line.slice(i + 1, j), scale, { ...look, italic: true })); i = j + 1; continue; }
    }
    plain += line[i++];
  }
  flush();
  return out;
}

// The names a fence may give a language by.
const TAGS: Record<string, Lang> = {
  js: 'js', javascript: 'js', jsx: 'js', ts: 'js', typescript: 'js', tsx: 'js', node: 'js', py: 'py', python: 'py', c: 'clike', cpp: 'clike', 'c++': 'clike',
  java: 'clike', go: 'clike', rust: 'clike', rs: 'clike', swift: 'clike', kotlin: 'clike', cs: 'clike', csharp: 'clike', sh: 'sh', bash: 'sh', zsh: 'sh',
  shell: 'sh', json: 'json',
};

// The spans of the code of a fence that names `tag`: the language it names, else a guess if it names none, else just a fixed width.
function fenced(code: string, tag: string): Span[] {
  const lang = TAGS[tag.toLowerCase()] ?? (tag ? null : guessLang(code));
  if (lang) return highlight(lang === 'json' ? prettyJson(code) ?? code : code, lang);
  return [{ ...span(code), mono: true }];
}

export function markup(text: string): Span[] {
  const spans: Span[] = [];
  let gap = false, scale = 1;
  const lines = text.split('\n');
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at];
    const fence = /^\s*```\s*([A-Za-z0-9+#_-]{0,20})\s*$/.exec(line);
    if (fence) {
      let end = at + 1;
      while (end < lines.length && !/^\s*```\s*$/.test(lines[end])) end++;
      if (spans.length) spans.push(span('\n', scale));
      if (gap) spans.push(span('\n', GAP));
      gap = false; scale = 1;
      spans.push(...fenced(lines.slice(at + 1, end).join('\n'), fence[1]));
      at = end;
      continue;
    }
    if (/^\s*$/.test(line)) { gap = spans.length > 0; continue; }
    const heading = /^#{1,6} +(\S.*)$/.exec(line), item = /^[-*•] +(\S.*)$/.exec(line);
    if (spans.length) spans.push(span('\n', scale));
    if (gap) spans.push(span('\n', GAP));
    gap = false;
    if (heading) { scale = HEADING; spans.push(...inline(heading[1], scale, { bold: true, accent: true })); }
    else if (item) { scale = 1; spans.push(span('•  ', 1, { accent: true }), ...inline(item[1], 1, {})); }
    else { scale = 1; spans.push(...inline(line, 1, {})); }
  }
  return spans;
}

// What the spans say, as the text to lay out.
export const shown = (spans: Span[]) => spans.map(s => s.text).join('');
