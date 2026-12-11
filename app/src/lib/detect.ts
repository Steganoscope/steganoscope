// What kind of text a text is, from its name and its start, so that the receiver draws it in the right way: the type goes in
// the header and is only ever used to pick how to draw (a type not known is drawn as plain text). The types are all of the form
// the header allows. The language of a piece of code is named as the highlighting library names it (`text/x-python`). No React
// Native imports, so it is tested in Node (test/detect.test.ts).
import { delimiterOf } from './csv.ts';
import { documentMime } from './documents.ts';
import { LANGS, languageOf, prettyJson, rank, type Lang } from './highlight.ts';

// How much of a text is looked at, and the most of it that is read whole to see that it is a document.
export const MAX_SAMPLE = 65_536;

// The kinds that are drawn by a drawer of our own and not by colouring: formatted text, pages and tables. Anything else that a
// name says is a language of the library, or nothing.
const OWN: Record<string, string> = {
  md: 'text/markdown', markdown: 'text/markdown', html: 'text/html', htm: 'text/html', json: 'text/x-json', csv: 'text/csv', tsv: 'text/csv',
};

const known = (ext: string) => Object.hasOwn(OWN, ext) || languageOf(ext) !== null;
const mimeOf = (lang: Lang, ext = '') => (ext === 'toml' ? 'text/x-toml' : `text/x-${lang}`);

// What a phone or a computer may say of a file that is text: types that say so, and types that say too little (it gives a file
// of code as "octet-stream", and a TypeScript file as video, which is what `.ts` once meant). A name decides only among the latter.
const TEXT_TYPES = new Set(['application/json', 'application/javascript', 'application/x-javascript', 'application/typescript', 'application/x-sh', 'application/x-python-code', 'application/x-httpd-php', 'application/xml', 'application/x-yaml', 'application/yaml', 'application/toml']);
const VAGUE_TYPES = new Set(['', 'application/octet-stream', 'video/mp2t', 'binary/octet-stream']);

export function textual(name: string, mime: string): boolean {
  const type = mime.split(';')[0].trim().toLowerCase();
  if (type.startsWith('text/') || TEXT_TYPES.has(type)) return true;
  const base = name.slice(name.lastIndexOf('/') + 1), dot = base.lastIndexOf('.');
  return VAGUE_TYPES.has(type) && dot >= 0 && known(base.slice(dot + 1).toLowerCase());
}

// The type to broadcast a file under: text is looked at (only its start, whatever its size), and anything else keeps the
// type it came with.
export function typeOf(name: string, mime: string, bytes: Uint8Array): string {
  if (!textual(name, mime)) return documentMime(name, mime) ?? mime;
  return detect(name, new TextDecoder().decode(bytes.subarray(0, MAX_SAMPLE + 1)));
}

const isJson = (text: string) => text.length <= MAX_SAMPLE && prettyJson(text) !== null;

// What the first line of a script says it is run by.
const SHEBANGS: [RegExp, Lang][] = [
  [/python/, 'python'], [/\b(node|deno|bun)\b/, 'javascript'], [/ruby/, 'ruby'], [/perl/, 'perl'], [/\blua\b/, 'lua'], [/\bRscript\b/, 'r'], [/\bphp\b/, 'php'],
  [/\b(ba|z|da)?sh\b/, 'bash'],
];

export function detect(name: string, text: string): string {
  const sample = text.slice(0, MAX_SAMPLE);
  const base = name.slice(name.lastIndexOf('/') + 1), dot = base.lastIndexOf('.');
  const ext = dot >= 0 && /^[A-Za-z0-9]{1,10}$/.test(base.slice(dot + 1)) ? base.slice(dot + 1).toLowerCase() : '';
  const own = Object.hasOwn(OWN, ext) ? OWN[ext] : undefined;
  if (own === 'text/x-json') return isJson(text) ? own : 'text/plain';
  if (own === 'text/csv') return delimiterOf(sample) ? own : 'text/plain';
  if (own) return own;
  const named = ext ? languageOf(ext) : null;
  if (named) return mimeOf(named, ext);

  const shebang = /^#!([^\n]*)/.exec(sample);
  if (shebang) for (const [pattern, lang] of SHEBANGS) if (pattern.test(shebang[1])) return mimeOf(lang);
  if (/^\s*<\?(php|=)/.test(sample)) return 'text/x-php';
  if (/^\s*<\?xml[\s?]/.test(sample)) return 'text/x-xml';
  if (/^\s*(<!doctype html|<html[\s>])/i.test(sample)) return 'text/html';
  if (/^\s*[[{]/.test(sample) && isJson(text)) return 'text/x-json';
  const guessed = guessLang(sample);
  if (guessed) return mimeOf(guessed);
  if (yamlish(sample)) return 'text/x-yaml';
  if (inish(sample)) return 'text/x-ini';
  if (delimiterOf(sample, 3)) return 'text/csv';
  return 'text/plain';
}

const lines = (text: string) => text.slice(0, 20_000).split('\n').slice(0, 100).map(l => l.trimEnd()).filter(l => l.trim() !== '');

// Whether a text is YAML: it starts with `---` and a line of key or list, or at least four of its first hundred lines are
// `key: value` and nine in ten are such a line, a list item, a comment or an indented line. A few lines of notes with colons
// in them are not.
function yamlish(text: string): boolean {
  const all = lines(text), key = /^\s*(- )?[A-Za-z_][\w.-]*:(\s+\S.*)?$/, other = /^(\s*- .*|\s*#.*|\s{2,}\S.*)$/;
  if (all.length >= 2 && /^---\s*$/.test(all[0]) && (key.test(all[1]) || /^\s*- /.test(all[1]))) return true;
  const keys = all.filter(l => key.test(l)).length, fits = all.filter(l => key.test(l) || other.test(l)).length;
  return keys >= 4 && fits * 10 >= all.length * 9;
}

// Whether a text is a settings file: its first line that is not a comment is a `[section]`, and at least two lines assign.
function inish(text: string): boolean {
  const all = lines(text).filter(l => !/^\s*[#;]/.test(l));
  return all.length >= 3 && /^\[[^\]\n]{1,100}\]$/.test(all[0].trim()) && all.filter(l => /^\s*[\w.-]+\s*=\s*\S/.test(l)).length >= 2;
}

// The lines that show a family of languages: what each one is written with at the start of a line, in code and hardly ever in
// prose. They are only a gate, to tell code from writing and to name the family; which language of the family it is, is left to
// the library (rank), which cannot tell code from writing and mistakes one family for another.
const CSS_PROPERTY = 'color|background(-\\w+)?|margin(-\\w+)?|padding(-\\w+)?|border(-\\w+)?|font(-\\w+)?|width|height|min-\\w+|max-\\w+|display|position|top|left|right|bottom|flex(-\\w+)?|grid(-\\w+)?|text-\\w+|line-height|z-index|opacity|overflow(-\\w)?|content|cursor|transition|transform|align-\\w+|justify-\\w+|gap';
const FAMILIES: { langs: Lang[]; signs: RegExp[] }[] = [
  { langs: ['python'], signs: [/^(import \w[\w.]*( as \w+)?|from [\w.]+ import .+)$/, /^(async )?def \w+\(.*\)\s*(->\s*[^:]+)?:$/, /^class \w+(\(.*\))?:$/, /^(elif .+|else|try|finally|except.*):$/, /^(if|for|while|with) .+:$/, /^(self\.|print\()/] },
  { langs: ['javascript', 'typescript'], signs: [/^(const|let|var) \w+\s*[:=]/, /^(export )?(async )?function\b\s*\w*\(/, /=>/, /^console\.\w+\(/, /^import .+ from ['"].+['"];?$/, /^export (default|const|class|function)\b/, /\brequire\(['"]/] },
  { langs: ['c', 'cpp', 'java', 'csharp'], signs: [/^#include\s*[<"]/, /^(int|void|char|double|float|long|unsigned|static)\s+[\w*]+\s*\(.*\)\s*\{?$/, /^(public|private|protected)\s.*[({]$/, /^package [\w.]+;$/, /^using [\w.]+;$/] },
  { langs: ['rust'], signs: [/^(pub )?fn \w+/, /^use [\w:]+(::\{.*\})?;$/, /^let mut\b/, /println!\(/, /^(pub )?(struct|enum|impl|trait|mod) \w+/] },
  { langs: ['go'], signs: [/^func (\(\w+ \*?\w+\) )?\w+\(/, /^package \w+$/, /^fmt\.\w+\(/, /^import \(?"[\w/.]+"\)?$/, /^\w+ := /] },
  { langs: ['bash'], signs: [/^(cd|ls|mkdir|rm|cp|mv|echo|export|source|sudo|apt|npm|git|curl|wget|chmod|grep|cat)\s+\S/, /^(if \[|for \w+ in\b|while )/, /^(fi|then|done|esac|else)$/, /\$\(|\$\{\w+\}/] },
  { langs: ['sql'], signs: [/^(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE|ALTER TABLE|DROP TABLE)\b/, /^(FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|(LEFT |RIGHT |INNER |OUTER )?JOIN)\b.+/, /^select\s.+\sfrom\s\w+/i, /^insert into\s+\w+/i, /^update\s+\w+\s+set\s/i, /^delete from\s+\w+/i, /^create table\b/i, /^alter table\s+\w+/i] },
  { langs: ['css'], signs: [/^[.#][\w-]+.*\{$/, /^@(media|import|font-face|keyframes|charset)\b/, new RegExp(`^\\s*(${CSS_PROPERTY})\\s*:\\s*[^;{}]+;$`)] },
  { langs: ['ruby'], signs: [/^def \w+[?!]?(\(.*\))?$/, /^end$/, /^(class|module) [A-Z]\w*(\s*<\s*[\w:]+)?$/, /^require(_relative)? ['"].+['"]$/, /^(puts|attr_accessor|attr_reader|attr_writer) .+/] },
  { langs: ['lua'], signs: [/^local (function \w+|\w+\s*=)/, /^function [\w.:]+\(.*\)$/, /^(then|elseif .+ then)$/, /^if .+ then$/, /^for .+ do$/] },
  { langs: ['perl'], signs: [/^use (strict|warnings);$/, /^my [$@%]\w+/, /^sub \w+\s*\{?$/, /^print ["'$].*;$/, /^package \w+(::\w+)*;$/] },
  { langs: ['r'], signs: [/^[\w.]+\s*<-\s*\S/, /^(library|require)\(\w+\)$/] },
  { langs: ['dart'], signs: [/^import 'package:.+';$/, /^import 'dart:\w+';$/, /^void main\(\)\s*(async\s*)?\{?$/, /^@override$/, /^class \w+ extends (State|StatelessWidget|StatefulWidget)\b/, /^(Future|Stream)<.+>\s+\w+\(/, /^Widget build\(/] },
];

// The language of code that has no name and no first line to say, or null when it is not clear: at least two lines show one
// family, they are at least two in five of the lines there are (one in five when there are three or more of them, since in a
// longer piece of code most lines are nesting and arguments), and no other family shows as many. A single line is never
// enough. Only the first hundred lines are looked at. Which language of a family is for the library to say.
export function guessLang(text: string): Lang | null {
  const all = lines(text).map(l => l.trim());
  if (all.length < 2) return null;
  const scores = FAMILIES.map(f => all.filter(line => f.signs.some(r => r.test(line))).length);
  const order = scores.map((n, i) => i).sort((a, b) => scores[b] - scores[a]);
  const top = scores[order[0]];
  if (!(top >= 2 && top > scores[order[1]] && (top * 5 >= all.length * 2 || (top >= 3 && top * 5 >= all.length)))) return null;
  const langs = FAMILIES[order[0]].langs;
  return langs.length === 1 ? langs[0] : rank(text, langs);
}

// How a text is drawn: by a drawer of our own (formatted text, a page, a table) or by colouring in a language.
export type Drawer = 'text' | 'html' | 'csv' | Lang;

// How a received text is drawn, by the type the header gives: the ones above, and plain text for every other.
export function drawerOf(mime: string): Drawer {
  if (mime === 'text/html') return 'html';
  if (mime === 'text/csv') return 'csv';
  if (mime === 'text/x-toml') return 'ini';
  const m = /^text\/x-([a-z0-9]+)$/.exec(mime);
  return m && (LANGS as string[]).includes(m[1]) ? (m[1] as Lang) : 'text';
}
