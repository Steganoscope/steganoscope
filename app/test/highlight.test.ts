import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS, MAX_CODE, highlight, languageOf, prettyJson, type Lang } from '../src/lib/highlight.ts';
import { shown } from '../src/lib/markup.ts';

const tones = (code: string, lang: Lang) => highlight(code, lang).filter(s => s.tone).map(s => `${s.tone}:${s.text}`);

// What the library colours is its own business; what is ours is that the main words, quotes and comments of each language
// are coloured, and that the text is never changed.
const SAMPLES: [Lang, string, string[]][] = [
  ['javascript', 'const a = "x" + 1; // c', ['keyword:const', 'string:"x"', 'number:1', 'comment:// c']],
  ['typescript', 'let a: string = "x"; // c', ['keyword:let', 'string:"x"', 'comment:// c']],
  ['python', 'def f(x):\n    return "a" # c', ['keyword:def', 'keyword:return', 'string:"a"', 'comment:# c']],
  ['java', 'public class A { int a = 1; String s = "x"; // c\n}', ['keyword:public', 'keyword:class', 'number:1', 'string:"x"', 'comment:// c']],
  ['c', '#include <stdio.h>\nint main() { return 0; } // c', ['keyword:int', 'keyword:return', 'number:0', 'comment:// c']],
  ['cpp', 'template <typename T> auto f() { return nullptr; } // c', ['keyword:template', 'keyword:typename', 'keyword:auto', 'keyword:nullptr', 'comment:// c']],
  ['csharp', 'public class A { int a = 1; string s = "x"; // c\n}', ['keyword:public', 'keyword:class', 'string:"x"', 'comment:// c']],
  ['go', 'func main() { x := 1 // c\n}', ['keyword:func', 'number:1', 'comment:// c']],
  ['rust', 'fn main() { let x = 1; // c\n}', ['keyword:fn', 'keyword:let', 'number:1', 'comment:// c']],
  ['swift', 'func f() -> Int { let x = 1 // c\n return x }', ['keyword:func', 'keyword:let', 'comment:// c', 'keyword:return']],
  ['kotlin', 'fun f(): Int { val x = 1 // c\n return x }', ['keyword:fun', 'keyword:val', 'comment:// c', 'keyword:return']],
  ['bash', 'if [ -n "$A" ]; then echo hi # c\nfi', ['keyword:if', 'keyword:then', 'keyword:echo', 'comment:# c', 'keyword:fi']],
  ['sql', "SELECT name, 1 FROM t WHERE a = 'x' -- c", ['keyword:SELECT', 'keyword:FROM', 'keyword:WHERE', "string:'x'", 'comment:-- c']],
  ['css', '/* c */\n@media (min-width: 10px) { a { color: red; content: "x"; } }', ['comment:/* c */', 'keyword:@media', 'number:10px', 'string:"x"']],
  ['php', '<?php\n// c\n$a = "x"; function f() { return 1; }', ['comment:// c', 'string:"x"', 'keyword:function', 'keyword:return']],
  ['ruby', 'def hi(x)\n  puts "a" # c\n  return nil\nend', ['keyword:def', 'string:"a"', 'comment:# c', 'keyword:return', 'keyword:end']],
  ['lua', 'local x = 1 -- c\nfunction f() return nil end', ['keyword:local', 'number:1', 'comment:-- c', 'keyword:function', 'keyword:end']],
  ['perl', 'use strict;\nmy $x = "a"; # c\nsub f { return 1 }', ['keyword:use', 'keyword:my', 'string:"a"', 'comment:# c', 'keyword:sub']],
  ['r', 'x <- c(1, 2) # c\nif (TRUE) "a"', ['number:1', 'comment:# c', 'keyword:if', 'keyword:TRUE', 'string:"a"']],
  ['dart', "import 'a.dart';\nvoid main() { final x = 1; // c\n}", ['keyword:import', "string:'a.dart'", 'keyword:void', 'keyword:final', 'comment:// c']],
  ['yaml', 'name: "x" # c\nport: 8080\nok: true', ['string:"x"', 'comment:# c', 'number:8080', 'keyword:true']],
  ['ini', '[server]\nhost = "a"\nport = 80 ; c', ['keyword:[server]', 'string:"a"', 'number:80', 'comment:; c']],
  ['xml', '<?xml version="1.0"?>\n<!-- c -->\n<a href="x">t</a>', ['string:"1.0"', 'comment:<!-- c -->', 'string:"x"']],
  ['json', '{"a": [1, true, null]}', ['number:1', 'keyword:true', 'keyword:null']],
];

test('every language the library is given has a sample, so none is left unchecked', () => {
  assert.deepEqual(SAMPLES.map(s => s[0]).sort(), [...LANGS].sort());
});

test('the main words, quotes, comments and numbers of each language are coloured, and the font is a fixed width', () => {
  for (const [lang, code, expected] of SAMPLES) {
    const got = tones(code, lang);
    for (const want of expected) assert.ok(got.includes(want), `${lang}: ${want} in ${got.join(' | ')}`);
    assert.ok(highlight(code, lang).every(s => s.mono), `${lang}: a fixed width`);
  }
});

test('a tag inside a comment stays a comment, a word that holds a keyword is not one, and tags and attributes are coloured', () => {
  assert.ok(tones('/** @param x the thing */ let a', 'javascript').includes('comment:/** @param x the thing */'));
  assert.ok(!tones('let constant = 1', 'javascript').includes('keyword:constant'));
  assert.ok(tones('<a href="x">t</a>', 'xml').some(t => t.startsWith('keyword:')), 'a tag and its attribute are coloured');
});

test('the text is never changed: no character is lost or added, whatever the language and the text', () => {
  const texts = [
    '', 'x', '"unterminated', "'''unterminated", '/* unterminated', '<!-- unterminated', '<a "unterminated', '[unterminated', '<?php ?>',
    'a & b < c > d "e" \'f\' &amp; &lt; &#x27;', '\u0000\u0001 weird ￿ \ud83d\ude00', '\r\n\r\n\t\t  \n', 'const a = "x" + 1; // note\n/* block\nmore */ let b = `t${a}`;',
    'def f(x):\n  """doc"""\n  return x # c\n', 'SELECT * FROM t -- c\n', '- - - :', '=begin\nx\n=end',
  ];
  for (const lang of LANGS) for (const code of texts) assert.equal(shown(highlight(code, lang)), code, `${lang}: ${JSON.stringify(code.slice(0, 20))}`);
});

test('a long text is cut at a bound, the rest drawn plain, and nothing else is lost', () => {
  for (const lang of ['javascript', 'python', 'xml', 'sql'] as const) {
    const code = 'let a = 1; // c\n'.repeat(MAX_CODE / 8);
    const spans = highlight(code, lang);
    assert.equal(shown(spans), code, `${lang}: all the text is there`);
    assert.ok(spans.length <= 4005, `${lang}: ${spans.length} spans`);
    assert.equal(spans[spans.length - 1].tone, undefined, `${lang}: what is past the bound is plain`);
  }
});

test('a line that is longer than the bound, such as minified code, ends the part given to the library; the rest is plain', () => {
  const code = 'let a = 1;\n' + 'x'.repeat(600) + '\nlet b = 2;';
  assert.deepEqual(tones(code, 'javascript'), tones('let a = 1;\n', 'javascript'));
  assert.equal(shown(highlight(code, 'javascript')), code);
  assert.deepEqual(tones('x'.repeat(5000) + '\nlet b = 2;', 'javascript'), []);
});

test('text made to be slow for the library, over many lines, is still bounded work in every language', () => {
  const rows = ['a'.repeat(200), 'a '.repeat(100), '"a'.repeat(100), '<a'.repeat(100), 'a.'.repeat(100), 'a('.repeat(100), '@a'.repeat(100), '1a'.repeat(100)];
  for (const lang of LANGS) for (const row of rows) {
    const code = (row + '\n').repeat(150);
    // CPU time, not the clock: work that grows without bound costs CPU every time, while a busy machine only delays it.
    const before = process.cpuUsage(), spans = highlight(code, lang), used = process.cpuUsage(before), best = Math.round((used.user + used.system) / 1000);
    assert.equal(shown(spans), code);
    assert.ok(best < 400, `${lang} used ${best} ms of CPU on ${JSON.stringify(row.slice(0, 6))} lines`);
  }
});

test('code that runs over the pieces it is given in still has all its text, and each piece is coloured', () => {
  const code = 'let a = 1; // c\n'.repeat(500);
  const spans = highlight(code, 'javascript');
  assert.equal(shown(spans), code);
  assert.ok(spans.filter(s => s.tone === 'keyword').length >= 400 && spans.filter(s => s.tone === 'comment').length >= 400, 'later pieces are coloured too');
});

test('what a name or an alias says is the language of the library, and what is not one is null', () => {
  const by: Record<string, Lang | null> = {
    js: 'javascript', JS: 'javascript', jsx: 'javascript', mjs: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', python: 'python',
    c: 'c', h: 'cpp', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', 'c++': 'cpp', java: 'java', cs: 'csharp', go: 'go', rs: 'rust', swift: 'swift', kt: 'kotlin',
    sh: 'bash', bash: 'bash', zsh: 'bash', shell: 'bash', sql: 'sql', css: 'css', php: 'php', rb: 'ruby', lua: 'lua', pl: 'perl', pm: 'perl', r: 'r', R: 'r', dart: 'dart',
    yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', properties: 'ini', xml: 'xml', plist: 'xml', json: 'json',
    txt: null, '': null, cobol: null, __proto__: null, constructor: null,
  };
  for (const [name, lang] of Object.entries(by)) assert.equal(languageOf(name), lang, name);
});

test('a hostile text is bounded work in every language, and always comes back as the same text', () => {
  const t = Date.now();
  const hostile = ['"'.repeat(20_000), '/*'.repeat(10_000), "'''".repeat(7_000), '<'.repeat(20_000), '<a '.repeat(7_000), '['.repeat(20_000), '('.repeat(20_000),
    '{'.repeat(20_000), '$'.repeat(20_000), 'a'.repeat(30_000), '1'.repeat(30_000), '- '.repeat(10_000), '\\'.repeat(20_000), '@a '.repeat(10_000), '0x'.repeat(10_000),
    'a:\n'.repeat(10_000), '=begin\n'.repeat(5_000), '<!--'.repeat(5_000), '#'.repeat(20_000), '`'.repeat(20_000)];
  for (const lang of LANGS) for (const code of hostile) {
    const start = Date.now(), spans = highlight(code, lang);
    assert.equal(shown(spans), code, `${lang}: ${code.slice(0, 8)}`);
    assert.ok(spans.length <= 4005);
    assert.ok(Date.now() - start < 2000, `${lang} took ${Date.now() - start} ms on ${JSON.stringify(code.slice(0, 8))}`);
  }
  assert.ok(Date.now() - t < 60_000, 'total ' + (Date.now() - t) + ' ms');
});

test('JSON is laid out with indents, and what is not JSON, or too deep, is refused', () => {
  assert.equal(prettyJson('{"a":[1,2,{"b":null}],"c":"d"}'), '{\n  "a": [\n    1,\n    2,\n    {\n      "b": null\n    }\n  ],\n  "c": "d"\n}');
  assert.equal(prettyJson(' [ ] '), '[]');
  assert.equal(prettyJson('{"a": '), null);
  assert.equal(prettyJson('42'), null, 'a document, not a bare value');
  assert.equal(prettyJson('{"a":1} trailing'), null);
  assert.equal(prettyJson('['.repeat(100_000) + ']'.repeat(100_000)), null, 'too deep');
  assert.equal(prettyJson('['.repeat(60) + ']'.repeat(60))?.includes('['), true, 'deep enough is fine');
  assert.equal(prettyJson('"x"'.repeat(1) + ' '.repeat(10)), null);
  assert.equal(prettyJson('{"a":"' + 'x'.repeat(MAX_CODE) + '"}'), null, 'too long');
});
