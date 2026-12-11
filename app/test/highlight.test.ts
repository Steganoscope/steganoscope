import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CODE, highlight, prettyJson } from '../src/lib/highlight.ts';
import { shown } from '../src/lib/markup.ts';

const tones = (code: string, lang: Parameters<typeof highlight>[1]) => highlight(code, lang).filter(s => s.tone).map(s => `${s.tone}:${s.text}`);

test('the tokens of code are cut without losing or adding a character', () => {
  const samples: [string, Parameters<typeof highlight>[1]][] = [
    ['const a = "x" + 1; // note\n/* block\nmore */ let b = `t${a}`;', 'js'], ['def f(x):\n  """doc"""\n  return x # c\n', 'py'],
    ['int main() { char *s = "a\\"b"; /* c */ return 0; }', 'clike'], ['if [ -n "$A" ]; then echo $A # c\nfi', 'sh'], ['{"a": [1, 2.5e3, true, null]}', 'json'],
    ['', 'js'], ['"unterminated', 'js'], ['/* unterminated', 'clike'], ["'''unterminated", 'py'], ['\u0000\u0001 weird ￿', 'js'],
  ];
  for (const [code, lang] of samples) assert.equal(shown(highlight(code, lang)), code, `${lang}: ${code.slice(0, 20)}`);
  assert.ok(highlight('let a', 'js').every(s => s.mono), 'code is set in a fixed width');
});

test('keywords, strings, comments and numbers are told apart', () => {
  assert.deepEqual(tones('const a = "x" + 1; // note', 'js'), ['keyword:const', 'string:"x"', 'number:1', 'comment:// note']);
  assert.deepEqual(tones('x = 1 /* c */ + 2', 'clike'), ['number:1', 'comment:/* c */', 'number:2']);
  assert.deepEqual(tones('def f(): return None # c', 'py'), ['keyword:def', 'keyword:return', 'keyword:None', 'comment:# c']);
  assert.deepEqual(tones("s = '''a\nb'''", 'py'), ["string:'''a\nb'''"]);
  assert.deepEqual(tones('if true; then echo "a" # c', 'sh'), ['keyword:if', 'keyword:then', 'string:"a"', 'comment:# c']);
  assert.deepEqual(tones('{"a": [1, true, null]}', 'json'), ['string:"a"', 'number:1', 'keyword:true', 'keyword:null']);
  assert.deepEqual(tones('let constant = 1', 'js'), ['keyword:let', 'number:1'], 'a word that holds a keyword is not one');
  assert.deepEqual(tones('a1 = x2 + 0x1F', 'js'), ['number:0x1F'], 'digits in a name are not a number');
  assert.deepEqual(tones('"a\\"b"', 'js'), ['string:"a\\"b"'], 'an escaped quote does not end it');
});

test('code is drawn from a bounded amount, in bounded spans, in linear time', () => {
  const t = Date.now();
  assert.equal(shown(highlight('a '.repeat(MAX_CODE), 'js')).length, MAX_CODE * 2, 'what is not drawn is cut, and nothing else');
  assert.ok(highlight('"'.repeat(MAX_CODE), 'js').length < 5000);
  assert.ok(highlight('/*'.repeat(MAX_CODE), 'clike').length < 5000);
  assert.ok(highlight("'''".repeat(MAX_CODE), 'py').length < 5000);
  assert.ok(highlight('1 '.repeat(500_000), 'js').length <= 20_001, 'spans are bounded');
  assert.ok(Date.now() - t < 3000, 'linear work: ' + (Date.now() - t) + ' ms');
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
