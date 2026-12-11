// What kind of text a text is, from its name and its start, so that the receiver draws it in the right way: the type goes in
// the header and is only ever used to pick how to draw (a type not known is drawn as plain text). The types are all of the form
// the header allows. No React Native imports, so it is tested in Node (test/detect.test.ts).
import { delimiterOf } from './csv.ts';
import { prettyJson, type Lang } from './highlight.ts';

// How much of a text is looked at, and the most of it that is read whole to see that it is a document.
export const MAX_SAMPLE = 65_536;

const BY_NAME: Record<string, string> = {
  md: 'text/markdown', markdown: 'text/markdown', html: 'text/html', htm: 'text/html', json: 'text/x-json', csv: 'text/csv', tsv: 'text/csv',
  js: 'text/x-js', mjs: 'text/x-js', cjs: 'text/x-js', jsx: 'text/x-js', ts: 'text/x-js', tsx: 'text/x-js', py: 'text/x-py',
  c: 'text/x-clike', h: 'text/x-clike', cc: 'text/x-clike', cpp: 'text/x-clike', hpp: 'text/x-clike', java: 'text/x-clike', go: 'text/x-clike',
  rs: 'text/x-clike', swift: 'text/x-clike', kt: 'text/x-clike', cs: 'text/x-clike', sh: 'text/x-sh', bash: 'text/x-sh', zsh: 'text/x-sh',
};

// What a phone or a computer may say of a file that is text: types that say so, and types that say too little (it gives a file
// of code as "octet-stream", and a TypeScript file as video, which is what `.ts` once meant). A name decides only among the latter.
const TEXT_TYPES = new Set(['application/json', 'application/javascript', 'application/x-javascript', 'application/typescript', 'application/x-sh', 'application/x-python-code', 'application/x-httpd-php']);
const VAGUE_TYPES = new Set(['', 'application/octet-stream', 'video/mp2t', 'binary/octet-stream']);

export function textual(name: string, mime: string): boolean {
  const type = mime.split(';')[0].trim().toLowerCase();
  if (type.startsWith('text/') || TEXT_TYPES.has(type)) return true;
  const base = name.slice(name.lastIndexOf('/') + 1), dot = base.lastIndexOf('.');
  return VAGUE_TYPES.has(type) && dot >= 0 && Object.hasOwn(BY_NAME, base.slice(dot + 1).toLowerCase());
}

// The type to broadcast a file under: text is looked at (only its start, whatever its size), and anything else keeps the
// type it came with.
export function typeOf(name: string, mime: string, bytes: Uint8Array): string {
  if (!textual(name, mime)) return mime;
  return detect(name, new TextDecoder().decode(bytes.subarray(0, MAX_SAMPLE + 1)));
}

const isJson = (text: string) => text.length <= MAX_SAMPLE && prettyJson(text) !== null;

export function detect(name: string, text: string): string {
  const sample = text.slice(0, MAX_SAMPLE);
  const base = name.slice(name.lastIndexOf('/') + 1), dot = base.lastIndexOf('.');
  const ext = dot >= 0 && /^[A-Za-z0-9]{1,8}$/.test(base.slice(dot + 1)) ? base.slice(dot + 1).toLowerCase() : '';
  const named = BY_NAME[ext];
  if (named === 'text/x-json') return isJson(text) ? named : 'text/plain';
  if (named === 'text/csv') return delimiterOf(sample) ? named : 'text/plain';
  if (named) return named;

  const shebang = /^#!([^\n]*)/.exec(sample);
  if (shebang) {
    if (/python/.test(shebang[1])) return 'text/x-py';
    if (/\b(node|deno|bun)\b/.test(shebang[1])) return 'text/x-js';
    if (/\b(ba|z|da)?sh\b/.test(shebang[1])) return 'text/x-sh';
  }
  if (/^\s*(<!doctype html|<html[\s>])/i.test(sample)) return 'text/html';
  if (/^\s*[[{]/.test(sample) && isJson(text)) return 'text/x-json';
  const guessed = guessLang(sample);
  if (guessed) return MIMES[guessed];
  if (delimiterOf(sample, 3)) return 'text/csv';
  return 'text/plain';
}

const MIMES: Record<Lang, string> = { js: 'text/x-js', py: 'text/x-py', clike: 'text/x-clike', sh: 'text/x-sh', json: 'text/x-json' };

// The lines that show a language: what each one is written with at the start of a line, in code and hardly ever in prose.
const SIGNS: Record<'js' | 'py' | 'clike' | 'sh', RegExp[]> = {
  py: [/^(import \w[\w.]*( as \w+)?|from [\w.]+ import .+)$/, /^def \w+\(.*\):$/, /^class \w+(\(.*\))?:$/, /^(elif .+|else|try|finally|except.*):$/, /^(if|for|while|with) .+:$/, /^(self\.|print\()/],
  js: [/^(const|let|var) \w+\s*[:=]/, /^(export )?(async )?function\b\s*\w*\(/, /=>/, /^console\.\w+\(/, /^import .+ from ['"].+['"];?$/, /^export (default|const|class|function)\b/, /\brequire\(['"]/],
  clike: [/^#include\s*[<"]/, /^(int|void|char|double|float|long|unsigned|static)\s+[\w*]+\s*\(.*\)\s*\{?$/, /^(public|private|protected)\s.*[({]$/, /^(pub )?(fn|func)\s+\w+\(/, /^(use [\w:]+;|package \w+|let mut\b|println!\(|fmt\.\w+\()/],
  sh: [/^(cd|ls|mkdir|rm|cp|mv|echo|export|source|sudo|apt|npm|git|curl|wget|chmod|grep|cat)\s+\S/, /^(if \[|for \w+ in\b|while )/, /^(fi|then|done|esac|else)$/, /\$\(|\$\{\w+\}/],
};

// The language of code that has no name and no first line to say, or null when it is not clear: at least two lines show one
// language, they are at least two in five of the lines there are, and no other language shows as many. A single line is never
// enough. Only the first hundred lines are looked at.
export function guessLang(text: string): 'js' | 'py' | 'clike' | 'sh' | null {
  const lines = text.slice(0, 20_000).split('\n').slice(0, 100).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const score = { js: 0, py: 0, clike: 0, sh: 0 };
  for (const line of lines)
    for (const lang of ['js', 'py', 'clike', 'sh'] as const) if (SIGNS[lang].some(r => r.test(line))) score[lang]++;
  const ranked = (Object.entries(score) as ['js' | 'py' | 'clike' | 'sh', number][]).sort((a, b) => b[1] - a[1]);
  return ranked[0][1] >= 2 && ranked[0][1] * 5 >= lines.length * 2 && ranked[0][1] > ranked[1][1] ? ranked[0][0] : null;
}

export type Drawer = 'text' | 'html' | 'csv' | 'json' | 'py' | 'js' | 'clike' | 'sh';

const DRAWERS: Record<string, Drawer> = {
  'text/html': 'html', 'text/csv': 'csv', 'text/x-json': 'json', 'text/x-py': 'py', 'text/x-js': 'js', 'text/x-clike': 'clike', 'text/x-sh': 'sh',
};

// How a received text is drawn, by the type the header gives: the ones above, and plain text for every other.
export const drawerOf = (mime: string): Drawer => (Object.hasOwn(DRAWERS, mime) ? DRAWERS[mime] : 'text');
