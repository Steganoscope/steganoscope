// Folding nested text: JSON, tags, indented blocks, sections and the blocks of languages written in braces. Where a text nests,
// which lines go when a fold is closed, and the text as it is then, with what is in a closed fold said in a few words. No React
// Native imports, so it is tested in Node (test/fold.test.ts).
import { shown, type Span } from './markup.ts';

// A block that can be closed: it starts at line `start`; lines `start + 1` to `hideTo` go when it is closed, and the text of the
// last of them is kept after the summary when `tail` is set (a line of only closing brackets or a closing tag). `depth` is how
// many blocks it is inside; `label` says what is in it.
export type Fold = { start: number; hideTo: number; tail: boolean; depth: number; label: string };

export const MAX_FOLDS = 2000;    // more folds than this in a text and it is left as it is
export const MAX_LINES = 100_000; // longer than this, likewise
const MAX_NEST = 64;              // brackets or tags nested deeper than this, likewise

type Family = 'json' | 'brace' | 'indent' | 'tags' | 'sections';
const FAMILY: Record<string, Family> = {
  json: 'json', xml: 'tags', ini: 'sections',
  python: 'indent', yaml: 'indent', ruby: 'indent', lua: 'indent', bash: 'indent',
  c: 'brace', cpp: 'brace', csharp: 'brace', css: 'brace', dart: 'brace', go: 'brace', java: 'brace', javascript: 'brace', kotlin: 'brace',
  perl: 'brace', php: 'brace', r: 'brace', rust: 'brace', swift: 'brace', typescript: 'brace',
};

// Whether texts drawn by `drawer` can be folded.
export const foldable = (drawer: string) => Object.hasOwn(FAMILY, drawer);

type Raw = { start: number; end: number; label?: string };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Brackets: `{` and `[` matched with what closes them, ignoring what is in a string or a comment (for JSON, strings are found here;
// for code, they are what the colouring marked). Brackets that do not match are passed over.
function braces(text: string, inert: Uint8Array | null, json: boolean): Raw[] | null {
  const out: Raw[] = [], stack: { open: string; line: number; commas: number; content: boolean }[] = [];
  let line = 0, inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') { line++; continue; }
    if (json) {
      if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; continue; }
      if (c === '"') { inString = true; if (stack.length) stack[stack.length - 1].content = true; continue; }
    } else if (inert && inert[i]) continue;
    const top = stack[stack.length - 1];
    if (c === '{' || c === '[') {
      if (top) top.content = true;
      if (stack.length >= MAX_NEST) return null;
      stack.push({ open: c, line, commas: 0, content: false });
    } else if (c === '}' || c === ']') {
      if (!top || (c === '}') !== (top.open === '{')) continue;
      stack.pop();
      if (line > top.line) {
        const n = top.content ? top.commas + 1 : 0;
        out.push({ start: top.line, end: line, label: json ? plural(n, top.open === '[' ? 'item' : 'key', top.open === '[' ? 'items' : 'keys') : undefined });
      }
      const parent = stack[stack.length - 1];
      if (parent) parent.content = true;
    } else if (c === ',') { if (top) top.commas++; }
    else if (top && c !== ' ' && c !== '\t' && c !== '\r') top.content = true;
  }
  return out;
}

// Tags: an element that opens on one line and closes on a later one, with how many elements are directly in it.
const TAG = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/([^\s>/]+)\s*>|<([^\s>/!?]+)(?:[^>"']|"[^"]*"|'[^']*')*?(\/?)>/g;
function tags(text: string): Raw[] | null {
  const out: Raw[] = [], stack: { name: string; line: number; children: number }[] = [];
  let line = 0, at = 0;
  for (const m of text.matchAll(TAG)) {
    for (; at < m.index; at++) if (text.charCodeAt(at) === 10) line++;
    const mark = line;
    for (const ch of m[0]) if (ch === '\n') line++;
    at = m.index + m[0].length;
    if (m[2] !== undefined && !m[3]) {
      if (stack.length) stack[stack.length - 1].children++;
      if (stack.length >= MAX_NEST) return null;
      stack.push({ name: m[2], line: mark, children: 0 });
    } else if (m[2] !== undefined) {
      if (stack.length) stack[stack.length - 1].children++;
    } else if (m[1] !== undefined) {
      const k = stack.map(s => s.name).lastIndexOf(m[1]);
      if (k < 0) continue;
      const open = stack[k];
      stack.length = k;
      if (line > open.line) out.push({ start: open.line, end: line, label: plural(open.children, 'child', 'children') });
    }
  }
  return out;
}

const indentOf = (s: string) => { let n = 0; for (const c of s) { if (c === ' ') n++; else if (c === '\t') n += 4; else break; } return n; };

// Indented blocks: a line followed by lines that are indented more, up to the last such line.
function indents(lines: string[]): Raw[] {
  const out: Raw[] = [], stack: { line: number; indent: number; child: boolean }[] = [];
  let lastLine = -1;
  const close = (entry: { line: number; child: boolean }, end: number) => { if (entry.child) out.push({ start: entry.line, end }); };
  lines.forEach((text, i) => {
    if (!text.trim()) return;
    const n = indentOf(text);
    while (stack.length && stack[stack.length - 1].indent >= n) close(stack.pop()!, lastLine);
    if (stack.length) stack[stack.length - 1].child = true;
    for (const s of stack) s.child = true;
    stack.push({ line: i, indent: n, child: false });
    lastLine = i;
  });
  while (stack.length) close(stack.pop()!, lastLine);
  return out;
}

// Sections of a settings file: from a `[name]` line to the line before the next, without the blank lines at the end.
function sections(lines: string[]): Raw[] {
  const out: Raw[] = [];
  let open = -1, last = -1;
  const close = () => { if (open >= 0 && last > open) out.push({ start: open, end: last }); };
  lines.forEach((text, i) => {
    if (/^\s*\[[^\]\n]+\]\s*$/.test(text)) { close(); open = i; last = i; }
    else if (text.trim()) last = i;
  });
  close();
  return out;
}

// The folds of a text, as spans drawn by `drawer`, outermost first. None when the text is too long, has too many folds, or nests too deeply.
export function foldsOf(spans: Span[], drawer: string): Fold[] {
  const family = FAMILY[drawer];
  if (!family) return [];
  const text = shown(spans), lines = text.split('\n');
  if (lines.length > MAX_LINES) return [];
  let raw: Raw[] | null;
  if (family === 'json') raw = braces(text, null, true);
  else if (family === 'brace') {
    const inert = new Uint8Array(text.length);
    let at = 0;
    for (const s of spans) { if (s.tone === 'string' || s.tone === 'comment') inert.fill(1, at, at + s.text.length); at += s.text.length; }
    raw = braces(text, inert, false);
  } else if (family === 'tags') raw = tags(text);
  else if (family === 'indent') raw = indents(lines);
  else raw = sections(lines);
  if (!raw) return [];
  // one fold for a line: the one that reaches farthest
  const byStart = new Map<number, Raw>();
  for (const r of raw) { const had = byStart.get(r.start); if (!had || r.end > had.end) byStart.set(r.start, r); }
  const sorted = [...byStart.values()].sort((a, b) => a.start - b.start);
  const folds: Fold[] = [], open: Raw[] = [];
  const closerOnly = family === 'tags' ? /^<\/[^>]+>$/ : /^[\]}),;\s]+$/;
  for (const r of sorted) {
    while (open.length && open[open.length - 1].end <= r.start) open.pop();
    const depth = open.length;
    open.push(r);
    const merged = (family === 'brace' || family === 'json' || family === 'tags') && closerOnly.test(lines[r.end].trim());
    const hideTo = family === 'brace' || family === 'json' || family === 'tags' ? (merged ? r.end : r.end - 1) : r.end;
    if (hideTo <= r.start) continue;
    const n = hideTo - r.start - (merged ? 1 : 0);
    folds.push({ start: r.start, hideTo, tail: merged, depth, label: r.label ?? plural(n, 'line', 'lines') });
    if (folds.length > MAX_FOLDS) return [];
  }
  return folds;
}

// What is closed when a text is opened: the outermost blocks stay open, and what is nested in them is closed.
export const defaultClosed = (folds: Fold[]) => new Set(folds.filter(f => f.depth >= 1).map(f => f.start));

// What the button does: folds to the first level, or opens everything when that is how it already is.
export function toggleAll(folds: Fold[], closed: ReadonlySet<number>): Set<number> {
  const first = defaultClosed(folds);
  return first.size > 0 && [...first].every(k => closed.has(k)) ? new Set() : first;
}

// The text with the folds in `closed` (their first lines) closed. `rows` says, for each line shown, which line of the whole text it is
// and which fold starts there (an index into `folds`, or -1); `starts` is where each line begins in the text of `spans`.
export type View = { spans: Span[]; rows: { line: number; fold: number }[]; starts: number[] };
export function view(spans: Span[], folds: Fold[], closed: ReadonlySet<number>): View {
  const text = shown(spans), lines = text.split('\n'), lineAt: number[] = [];
  let at = 0;
  for (const l of lines) { lineAt.push(at); at += l.length + 1; }
  const spanAt: number[] = [];
  at = 0;
  for (const s of spans) { spanAt.push(at); at += s.text.length; }
  // The spans of `text[from, to)`.
  const cut = (from: number, to: number): Span[] => {
    const out: Span[] = [];
    let lo = 0, hi = spans.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (spanAt[mid] <= from) lo = mid; else hi = mid - 1; }
    for (let k = lo; k < spans.length && spanAt[k] < to; k++) {
      const a = Math.max(from, spanAt[k]) - spanAt[k], b = Math.min(to, spanAt[k] + spans[k].text.length) - spanAt[k];
      if (b > a) out.push(a === 0 && b === spans[k].text.length ? spans[k] : { ...spans[k], text: spans[k].text.slice(a, b) });
    }
    return out;
  };
  const foldAt = new Map<number, number>();
  folds.forEach((f, k) => foldAt.set(f.start, k));
  const newline: Span = { text: '\n', bold: false, italic: false, accent: false, scale: 1 };
  const out: Span[] = [], rows: View['rows'] = [], starts: number[] = [];
  let length = 0;
  const push = (s: Span[]) => { for (const x of s) { out.push(x); length += x.text.length; } };
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) push([newline]);
    starts.push(length);
    const k = foldAt.get(i) ?? -1;
    rows.push({ line: i, fold: k });
    if (k >= 0 && closed.has(i)) {
      const f = folds[k], first = lines[i].replace(/\s+$/, '');
      push(cut(lineAt[i], lineAt[i] + first.length));
      push([{ text: ` ${f.label}`, bold: false, italic: false, accent: false, scale: 1, mono: true, tone: 'comment' }]);
      if (f.tail) {
        const last = lines[f.hideTo], lead = last.length - last.trimStart().length;
        push([{ text: ' ', bold: false, italic: false, accent: false, scale: 1, mono: true }]);
        push(cut(lineAt[f.hideTo] + lead, lineAt[f.hideTo] + last.replace(/\s+$/, '').length));
      }
      i = f.hideTo;
    } else {
      push(cut(lineAt[i], lineAt[i] + lines[i].length));
    }
  }
  return { spans: out, rows, starts };
}
