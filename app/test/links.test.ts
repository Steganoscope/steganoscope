import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_LINKS, MAX_URL, findLinks, linkAt, linkify, parseLink } from '../src/lib/links.ts';
import type { Span } from '../src/lib/markup.ts';

test('an http or https address is read into where it goes', () => {
  assert.deepEqual(parseLink('https://example.com/a/b?c=1#d'), { href: 'https://example.com/a/b?c=1#d', scheme: 'https', host: 'example.com', unusual: false });
  assert.deepEqual(parseLink('http://Example.COM:8080/'), { href: 'http://example.com:8080/', scheme: 'http', host: 'example.com:8080', unusual: false });
  assert.equal(parseLink('HTTPS://EXAMPLE.COM')?.href, 'https://example.com');
  assert.equal(parseLink('http://localhost/x')?.host, 'localhost');
  assert.equal(parseLink('http://192.168.0.1:80/')?.host, '192.168.0.1:80');
});

test('nothing but http and https is ever an address', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'tel:+441234', 'sms:123', 'mailto:a@b.c', 'file:///etc/passwd', 'intent://x#Intent;end', 'ftp://example.com',
    'data:text/html,<script>1</script>', 'vbscript:x', 'ws://example.com', '//example.com', 'example.com', 'www.example.com', 'http:example.com', 'https:/example.com', ''])
    assert.equal(parseLink(bad), null, bad);
});

test('an address that hides where it goes, or is not one, is refused', () => {
  for (const bad of ['http://user@evil.com', 'https://good.com@evil.com/', 'http://user:pw@evil.com', 'http://', 'https:///path', 'http://a b.com', 'http://exa\u0000mple.com',
    'http://exa\nmple.com', 'http://example.com/\u0007', 'http://example.com/a b', 'http://-bad.com', 'http://bad-.com', 'http://a..b.com', 'http://.a.com', 'http://[::1]/',
    'http://example.com:0/', 'http://example.com:99999/', 'http://example.com:80a/', 'http://exa_mple.com', 'http://exa%6Dple.com', 'http://exa mple.com', 'http://ex\\ample.com',
    'http://' + 'a'.repeat(300) + '.com', 'http://example.com/' + 'a'.repeat(MAX_URL)])
    assert.equal(parseLink(bad), null, bad.slice(0, 50));
});

test('a host in other letters, or in punycode, is marked as unusual, so that it is shown in full', () => {
  assert.equal(parseLink('http://exаmple.com/')?.unusual, true, 'a Cyrillic а');
  assert.equal(parseLink('http://xn--exmple-cua.com/')?.unusual, true);
  assert.equal(parseLink('http://münchen.de/')?.unusual, true);
  assert.equal(parseLink('http://example.com/ü')?.unusual, false, 'only the host counts');
  assert.equal(parseLink('http://example.com/ü')?.href, 'http://example.com/ü');
});

test('addresses are found in text, without the punctuation that ends a sentence', () => {
  const text = 'See https://example.com/a, or (http://b.org/x). Not javascript:alert(1), nor www.c.com. Also <https://d.net/y>!';
  const found = findLinks(text).map(l => text.slice(l.start, l.end));
  assert.deepEqual(found, ['https://example.com/a', 'http://b.org/x', 'https://d.net/y']);
  assert.deepEqual(findLinks('no addresses here: ftp://x.y or tel:1'), []);
  assert.equal(findLinks('http://a.com/(x)')[0] && 'http://a.com/(x)'.slice(0, findLinks('http://a.com/(x)')[0].end), 'http://a.com/(x)', 'balanced brackets stay');
  assert.deepEqual(findLinks('http://user@evil.com/'), [], 'a disguised address is not an address');
});

test('few addresses are found, and the work is bounded', () => {
  assert.equal(findLinks('http://a.com '.repeat(MAX_LINKS * 3)).length, MAX_LINKS);
  const t = Date.now();
  findLinks('http://' + 'a'.repeat(1_000_000));
  findLinks('h'.repeat(1_000_000));
  findLinks('http://a.com/'.repeat(100_000));
  assert.ok(Date.now() - t < 2000, 'linear work');
});

const plain = (text: string, more: Partial<Span> = {}): Span => ({ text, bold: false, italic: false, accent: false, scale: 1, ...more });

test('spans are cut at an address, which is carried by the span that shows it', () => {
  const out = linkify([plain('go to https://example.com now'), plain('', { gap: 5 }), plain('bold', { bold: true })]);
  assert.deepEqual(out.map(s => s.text), ['go to ', 'https://example.com', ' now', '', 'bold']);
  assert.deepEqual(out.map(s => s.link), [undefined, 'https://example.com', undefined, undefined, undefined]);
  assert.equal(out[1].accent, true);
  assert.equal(out[3].gap, 5, 'a gap is left as it is');
  assert.equal(out[4].bold, true);
  assert.equal(linkify([plain('http://user@evil.com')]).every(s => s.link === undefined), true);
  const bold = linkify([plain('see http://a.com', { bold: true })]);
  assert.equal(bold[1].bold, true, 'the look of the span stays');
});

test('linkAt says which link a character of the laid-out text is in, and where the link runs', () => {
  const spans = linkify([plain('go to https://example.com now')]);
  assert.equal(linkAt(spans, 0), null);
  assert.deepEqual(linkAt(spans, 6), { href: 'https://example.com', start: 6, end: 25 });
  assert.deepEqual(linkAt(spans, 24), { href: 'https://example.com', start: 6, end: 25 });
  assert.equal(linkAt(spans, 25), null, 'the end is outside');
  assert.equal(linkAt(spans, -1), null);
  assert.equal(linkAt(spans, 9999), null);
  assert.equal(linkAt([], 0), null);
});

test('linkAt counts a gap as the one character it takes in the layout', () => {
  const spans = linkify([plain('a '), plain('\uFFFC', { gap: 40 }), plain(' see http://b.org')]);
  const at = 2 + 1 + 5;
  assert.equal(linkAt(spans, at)?.href, 'http://b.org');
  assert.equal(linkAt(spans, 2), null);
});
