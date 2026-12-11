// Addresses in text: found, checked and kept as text. Only http and https are ever addresses; one that hides where it goes
// (a name and password before the host, odd characters, a host that is not a host) is not one. Nothing here opens anything:
// a tap offers the address in a sheet that shows it in full (see docs/app.md). No React Native imports, so it is tested in
// Node (test/links.test.ts).
import type { Span } from './markup.ts';

export const MAX_URL = 2048;
export const MAX_LINKS = 100;

export type Link = { href: string; scheme: 'http' | 'https'; host: string; unusual: boolean };

const BAD = /[\s\u0000-\u001f\u007f-\u009f\\<>"`{}|^]/;

// The address as it will be opened and shown, or null if it is not an http or https address of the plain kind. `unusual`
// says the host is in other letters or in punycode, so that a sheet shows it in full.
export function parseLink(text: string): Link | null {
  if (text.length > MAX_URL) return null;
  const m = /^(https?):\/\/([^/?#]*)(.*)$/is.exec(text);
  if (!m) return null;
  const scheme = m[1].toLowerCase() as 'http' | 'https', authority = m[2], rest = m[3];
  if (!authority || BAD.test(authority) || BAD.test(rest) || authority.includes('@') || authority.includes('%') || authority.includes('[')) return null;
  const colon = authority.lastIndexOf(':');
  let host = authority, port = '';
  if (colon >= 0) {
    host = authority.slice(0, colon);
    port = authority.slice(colon + 1);
    if (!/^[0-9]{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) return null;
  }
  host = host.toLowerCase();
  if (!host || host.length > 253) return null;
  let unusual = false;
  for (const label of host.split('.')) {
    if (!label || label.length > 63 || label.startsWith('-') || label.endsWith('-')) return null;
    if (/[^a-z0-9-]/.test(label.replace(/[ -￿]/g, ''))) return null;
    if (/[ -￿]/.test(label) || label.startsWith('xn--')) unusual = true;
  }
  const shown = port ? `${host}:${port}` : host;
  return { href: `${scheme}://${shown}${rest}`, scheme, host: shown, unusual };
}

// Where the addresses are in a text, as ranges of it, at most MAX_LINKS of them. A run of characters that is not an address
// is passed over whole, so the work is the length of the text.
export function findLinks(text: string): { start: number; end: number; link: Link }[] {
  const found: { start: number; end: number; link: Link }[] = [], start = /https?:\/\//gi;
  for (let m = start.exec(text); m && found.length < MAX_LINKS; m = start.exec(text)) {
    let end = m.index;
    while (end < text.length && end - m.index <= MAX_URL && !/[\s<>"'`]/.test(text[end])) end++;
    let stop = end;
    for (;;) {
      const last = text[stop - 1], run = text.slice(m.index, stop);
      if (last !== undefined && '.,;:!?'.includes(last)) stop--;
      else if (last === ')' && count(run, ')') > count(run, '(')) stop--;
      else if (last === ']' && count(run, ']') > count(run, '[')) stop--;
      else break;
    }
    const link = parseLink(text.slice(m.index, stop));
    if (link) found.push({ start: m.index, end: stop, link });
    start.lastIndex = Math.max(end, m.index + 1);
  }
  return found;
}

function count(s: string, c: string) {
  let n = 0;
  for (let i = s.indexOf(c); i >= 0; i = s.indexOf(c, i + 1)) n++;
  return n;
}

// The spans cut at the addresses in them, each address a span of its own that carries it. A gap, and a span that already is a
// link, are left as they are.
export function linkify(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    const links = s.gap !== undefined || s.link ? [] : findLinks(s.text);
    if (!links.length) { out.push(s); continue; }
    let at = 0;
    for (const { start, end, link } of links) {
      if (start > at) out.push({ ...s, text: s.text.slice(at, start) });
      out.push({ ...s, text: s.text.slice(start, end), accent: true, link: link.href });
      at = end;
    }
    if (at < s.text.length) out.push({ ...s, text: s.text.slice(at) });
  }
  return out;
}

// The link that the `index`th character of the laid-out text (the spans' texts one after the other) is in, and where it runs.
export function linkAt(spans: Span[], index: number): { href: string; start: number; end: number } | null {
  let at = 0;
  for (const s of spans) {
    const end = at + s.text.length;
    if (index < end) return s.link && index >= at ? { href: s.link, start: at, end } : null;
    at = end;
  }
  return null;
}
