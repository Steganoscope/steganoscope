// A table of comma, semicolon or tab separated values, read into rows of cells, within fixed sizes: what is beyond them is
// cut and the table says so. Quotes hold delimiters, quotes and line ends. No React Native imports, so it is tested in Node
// (test/csv.test.ts).
import type { Span } from './markup.ts';

export const MAX_ROWS = 2000;
export const MAX_COLUMNS = 32;
export const MAX_CELL = 200;
const MAX_INPUT = 1_000_000;

export type Table = { rows: string[][]; cut: boolean };
type Delimiter = ',' | ';' | '\t';

// Reads up to `limit` rows. A row with nothing in it, not even a delimiter or a quote, is not a row.
function read(text: string, delimiter: string, limit: number): Table {
  const rows: string[][] = [];
  let cut = false, row: string[] = [], cell = '', quoted = false, started = false, touched = false;
  const end = () => {
    if (touched || row.length) {
      row.push(cell);
      if (row.length > MAX_COLUMNS) { row.length = MAX_COLUMNS; cut = true; }
      rows.push(row);
    }
    row = []; cell = ''; touched = false; started = false;
  };
  const n = Math.min(text.length, MAX_INPUT);
  if (text.length > MAX_INPUT) cut = true;
  for (let i = 0; i < n && rows.length < limit; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { add('"'); i++; } else quoted = false; } else add(c);
      continue;
    }
    if (c === '"' && !started) { quoted = true; started = true; touched = true; continue; }
    if (c === delimiter) { row.push(cell); cell = ''; started = false; touched = true; continue; }
    if (c === '\r') { if (text[i + 1] === '\n') continue; end(); continue; }
    if (c === '\n') { end(); continue; }
    started = true; touched = true; add(c);
  }
  if (rows.length < limit) end();
  if (rows.length > MAX_ROWS) { rows.length = MAX_ROWS; cut = true; }
  return { rows, cut };
  function add(c: string) { if (cell.length < MAX_CELL) cell += c; else cut = true; }
}

// The delimiter that splits every one of the first rows into the same number, more than one, of cells; null if none does.
export function delimiterOf(text: string, minRows = 2): Delimiter | null {
  const sample = text.slice(0, 65_536);
  for (const d of [',', ';', '\t'] as const) {
    const { rows } = read(sample, d, 20);
    if (rows.length >= minRows && rows[0].length > 1 && rows.every(r => r.length === rows[0].length)) return d;
  }
  return null;
}

export function csv(text: string, delimiter?: string): Table {
  const { rows, cut } = read(text, delimiter ?? delimiterOf(text) ?? ',', MAX_ROWS + 1);
  return rows.length > MAX_ROWS ? { rows: rows.slice(0, MAX_ROWS), cut: true } : { rows, cut };
}

const COLUMN = 24; // the widest a column is drawn

// A table as lines of a fixed width, its cells lined up in columns, the first row (when there are more) in bold, and a mark
// at the end of one that was cut.
export function tableSpans({ rows, cut }: Table): Span[] {
  const width: number[] = [];
  const cells = rows.map(r => r.map(c => { const one = c.replace(/\s+/g, ' ').trim(); return one.length > COLUMN ? one.slice(0, COLUMN - 1) + '…' : one; }));
  for (const r of cells) r.forEach((c, i) => { width[i] = Math.max(width[i] ?? 0, c.length); });
  const spans: Span[] = cells.map((r, k) => ({
    text: r.map((c, i) => (i < r.length - 1 ? c.padEnd(width[i]) : c)).join('  │  ') + (k < cells.length - 1 || cut ? '\n' : ''),
    bold: k === 0 && cells.length > 1, italic: false, accent: false, scale: 1, mono: true,
  }));
  if (cut) spans.push({ text: '…', bold: false, italic: false, accent: true, scale: 1, mono: true });
  return spans;
}
