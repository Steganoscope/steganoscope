// Code drawn with its words told apart, and JSON laid out with indents. The words are found by highlight.js, a library that only
// reads the text and tells where a keyword, a string, a comment or a number is; here its answer is turned into our own spans, so
// the text is never read as anything but text, and only the look changes. What is given to it is bounded: a long text is cut
// (the rest is drawn plain), and what does not come back as the same text is drawn plain too. No React Native imports, so it is
// tested in Node (test/highlight.test.ts).
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import dart from 'highlight.js/lib/languages/dart';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import lua from 'highlight.js/lib/languages/lua';
import perl from 'highlight.js/lib/languages/perl';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import r from 'highlight.js/lib/languages/r';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import type { Span, Tone } from './markup.ts';

export const MAX_CODE = 200_000;  // characters in a text that are looked at; the rest is drawn plain
export const MAX_TOKENS = 4000;   // spans cut; after that the rest is drawn plain
const MAX_LIBRARY = 20_000;       // characters given to the library in all; the rest of a long text is drawn plain
const PIECE = 1500;               // characters given to it in one call: its time can grow with the square of that, so a text goes in pieces
const MAX_LINE = 500;             // the longest line given to it: its time grows with the square of a line's length (minified code)
const MAX_DEPTH = 64;

// The languages that are told apart, by the library's own names (which are also what the header's type carries after `text/x-`).
const REGISTERED = {
  bash, c, cpp, csharp, css, dart, go, ini, java, javascript, json, kotlin, lua, perl, php, python, r, ruby, rust, sql, swift, typescript, xml, yaml,
};
export type Lang = keyof typeof REGISTERED;
export const LANGS = Object.keys(REGISTERED) as Lang[];
for (const name of LANGS) hljs.registerLanguage(name, REGISTERED[name]);

// What a name (the end of a file's name, or the word that follows a fence) says: a language of the library, or its alias, by
// the library's own aliases and a few more.
const NAMES = new Map<string, Lang>();
for (const name of LANGS) {
  NAMES.set(name, name);
  for (const alias of hljs.getLanguage(name)?.aliases ?? []) NAMES.set(alias.toLowerCase(), name);
}
for (const [alias, name] of Object.entries({
  h: 'cpp', hpp: 'cpp', cc: 'cpp', cxx: 'cpp', hxx: 'cpp', 'c++': 'cpp', mjs: 'javascript', cjs: 'javascript', node: 'javascript', shell: 'bash', zsh: 'bash',
  toml: 'ini', cfg: 'ini', conf: 'ini', properties: 'ini', yml: 'yaml', rake: 'ruby', xsd: 'xml', xsl: 'xml', xslt: 'xml', plist: 'xml', rss: 'xml', atom: 'xml',
} as Record<string, Lang>)) NAMES.set(alias, name);
export const languageOf = (name: string): Lang | null => NAMES.get(name.toLowerCase()) ?? null;

// How what the library tags is coloured: the words of a language and of its markup, text in quotes, comments and numbers.
// Anything else is left plain. A tag inside another one takes the colour of the outer one when it has none of its own.
const TONES: Record<string, Tone> = {
  keyword: 'keyword', literal: 'keyword', built_in: 'keyword', type: 'keyword', name: 'keyword', attr: 'keyword', attribute: 'keyword',
  section: 'keyword', meta: 'keyword', 'selector-tag': 'keyword', 'selector-id': 'keyword', 'selector-class': 'keyword', 'selector-attr': 'keyword',
  'selector-pseudo': 'keyword', string: 'string', regexp: 'string', symbol: 'string', char: 'string', comment: 'comment', doctag: 'comment', number: 'number',
};
const toneOf = (classes: string): Tone | undefined => {
  for (const c of classes.split(' ')) { const t = TONES[c.replace(/^hljs-/, '')]; if (t) return t; }
  return undefined;
};

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'" };
const unescape = (s: string) => s.replace(/&(amp|lt|gt|quot|#x27|#39);/g, m => ENTITIES[m]);

const plainSpan = (text: string): Span => ({ text, bold: false, italic: false, accent: false, scale: 1, mono: true });

// Adds a stretch of text to spans: it joins the last one when it has the same colour, and after MAX_TOKENS everything joins the last.
function append(out: Span[], text: string, tone: Tone | undefined) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && out.length >= MAX_TOKENS) out[out.length - 1] = { ...last, text: last.text + text, tone: last.tone === tone ? tone : undefined };
  else if (last && last.tone === tone) last.text += text;
  else out.push(tone ? { ...plainSpan(text), tone } : plainSpan(text));
}

// The library's answer (the text with its words in <span class="hljs-...">) added to spans.
function addHtml(out: Span[], html: string) {
  const stack: (Tone | undefined)[] = [];
  for (const m of html.matchAll(/<span class="([^"]*)">|<\/span>|([^<]+)/g)) {
    if (m[2] !== undefined) append(out, unescape(m[2]), stack.findLast(t => t !== undefined));
    else if (m[1] !== undefined) stack.push(toneOf(m[1]));
    else stack.pop();
  }
}

// How much of a text is given to the library: the first MAX_LIBRARY characters, up to the first line that is longer than MAX_LINE.
function libraryEnd(code: string): number {
  const end = Math.min(code.length, MAX_CODE, MAX_LIBRARY);
  for (let start = 0; start < end; ) {
    const nl = code.indexOf('\n', start), stop = nl < 0 || nl > end ? end : nl;
    if (stop - start > MAX_LINE) return start;
    start = stop + 1;
  }
  return end;
}

// Which of some languages a code reads most like, by how much of it each one's rules take for their own words: the first of them
// when none stands out. Only the start of the code is looked at.
export function rank(code: string, langs: readonly Lang[]): Lang {
  const sample = code.slice(0, Math.min(libraryEnd(code), 2000));
  let best = langs[0], top = -1;
  for (const lang of langs) {
    try {
      const relevance = hljs.highlight(sample, { language: lang, ignoreIllegals: true }).relevance;
      if (relevance > top) { top = relevance; best = lang; }
    } catch { /* a language that refuses is not chosen */ }
  }
  return best;
}

// The spans of a code in a language. The text is given to the library in pieces that end at a line, and what it gives back is
// checked to be the same text; where it is not, or the library refuses, that piece is drawn plain: the look may fail, the text
// never changes. A piece does not know what came before it, so a comment or a string that runs over two pieces is coloured
// from the start of the second as if it were code.
export function highlight(code: string, lang: Lang): Span[] {
  const end = libraryEnd(code), out: Span[] = [];
  for (let start = 0; start < end; ) {
    let stop = Math.min(end, start + PIECE);
    if (stop < end) { const nl = code.lastIndexOf('\n', stop - 1); if (nl >= start) stop = nl + 1; }
    const piece = code.slice(start, stop), got: Span[] = [];
    try {
      addHtml(got, hljs.highlight(piece, { language: lang, ignoreIllegals: true }).value);
      if (got.map(g => g.text).join('') !== piece) throw new Error('changed');
      for (const g of got) append(out, g.text, g.tone);
    } catch {
      append(out, piece, undefined);
    }
    start = stop;
  }
  append(out, code.slice(end), undefined);
  return out;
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
