// Code drawn with its words told apart, and JSON laid out with indents. Only the look changes: the text is never read as
// anything but text, and the work is a single pass over a bounded amount of it. No React Native imports, so it is tested in
// Node (test/highlight.test.ts).
import type { Span, Tone } from './markup.ts';

export const MAX_CODE = 200_000; // characters looked at; the rest is drawn plain
export const MAX_TOKENS = 4000;  // spans cut; after that the rest is drawn plain
const MAX_DEPTH = 64;

export type Lang = 'js' | 'py' | 'clike' | 'sh' | 'json';

const words = (s: string) => new Set(s.split(' '));
const LANGS: Record<Lang, { keywords: Set<string>; line?: string; block?: boolean; quotes: string; multiline?: string; triple?: boolean }> = {
  js: { keywords: words('const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of this null undefined true false void delete yield static interface type enum implements public private protected readonly'), line: '//', block: true, quotes: '\'"`', multiline: '`' },
  py: { keywords: words('def class return if elif else for while in not and or is import from as with try except finally raise pass break continue lambda yield None True False global nonlocal async await del assert'), line: '#', quotes: '\'"', triple: true },
  clike: { keywords: words('int long short char float double void unsigned signed const static struct union enum typedef return if else for while do switch case break continue sizeof class public private protected new delete this null nullptr true false fn let mut impl trait use pub mod match func package import var type interface go defer range string bool final abstract extends implements throws try catch finally throw namespace using virtual override'), line: '//', block: true, quotes: '\'"' },
  sh: { keywords: words('if then else elif fi for while until do done case esac function in select time return exit export local readonly unset'), line: '#', quotes: '\'"' },
  json: { keywords: words('true false null'), quotes: '"' },
};

const identStart = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$';
const digit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const identChar = (c: string | undefined) => c !== undefined && (identStart(c) || digit(c));

export function highlight(code: string, lang: Lang): Span[] {
  const cfg = LANGS[lang], n = code.length, out: Span[] = [];
  const push = (text: string, tone?: Tone) => { if (text) out.push({ text, bold: false, italic: false, accent: false, scale: 1, mono: true, ...(tone ? { tone } : {}) }); };
  let i = 0, plain = 0;
  while (i < n && i < MAX_CODE && out.length < MAX_TOKENS) {
    const c = code[i];
    let end = -1, tone: Tone = 'string';
    if (cfg.line && code.startsWith(cfg.line, i) && (lang !== 'sh' || i === 0 || /\s/.test(code[i - 1]))) {
      const eol = code.indexOf('\n', i);
      end = eol < 0 ? n : eol; tone = 'comment';
    } else if (cfg.block && code.startsWith('/*', i)) {
      const close = code.indexOf('*/', i + 2);
      end = close < 0 ? n : close + 2; tone = 'comment';
    } else if (cfg.quotes.includes(c) && (lang !== 'clike' || c !== "'" || code.indexOf("'", i + 1) - i <= 6)) {
      end = stringEnd(code, i, c, cfg);
    } else if (digit(c) && !identChar(code[i - 1])) {
      end = i + 1;
      while (end < n && /[0-9A-Za-z_.]/.test(code[end])) end++;
      tone = 'number';
    } else if (identStart(c)) {
      let j = i + 1;
      while (j < n && identChar(code[j])) j++;
      if (!cfg.keywords.has(code.slice(i, j))) { i = j; continue; }
      end = j; tone = 'keyword';
    } else { i++; continue; }
    push(code.slice(plain, i));
    push(code.slice(i, end), tone);
    i = plain = end;
  }
  push(code.slice(plain));
  return out;
}

// Where a string that opens at `at` with `quote` ends: after its closing quote, or where its line (or the text) ends.
function stringEnd(code: string, at: number, quote: string, cfg: { multiline?: string; triple?: boolean }): number {
  const n = code.length;
  if (cfg.triple && code.startsWith(quote.repeat(3), at)) {
    const close = code.indexOf(quote.repeat(3), at + 3);
    return close < 0 ? n : close + 3;
  }
  for (let j = at + 1; j < n; j++) {
    const c = code[j];
    if (c === '\\') j++;
    else if (c === quote) return j + 1;
    else if (c === '\n' && cfg.multiline !== quote) return j;
  }
  return n;
}

// Whether brackets nest no deeper than MAX_DEPTH, outside strings, so that a parser is never given a text that is too deep.
function shallow(text: string): boolean {
  let depth = 0, inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; }
    else if (c === '"') inString = true;
    else if (c === '[' || c === '{') { if (++depth > MAX_DEPTH) return false; }
    else if (c === ']' || c === '}') depth--;
  }
  return true;
}

// A JSON document (an object or a list) laid out with two-space indents, or null if it is not one, is too long or is nested
// too deeply.
export function prettyJson(text: string): string | null {
  if (text.length > MAX_CODE || !/^\s*[[{]/.test(text) || !shallow(text)) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' ? JSON.stringify(value, null, 2) : null;
  } catch {
    return null;
  }
}
