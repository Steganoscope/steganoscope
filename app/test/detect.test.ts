import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SAMPLE, detect, drawerOf, guessLang, typeOf } from '../src/lib/detect.ts';

test('a name that says what the text is, and a text that agrees, give its type', () => {
  assert.equal(detect('notes.md', '# Title\n\nSome words'), 'text/markdown');
  assert.equal(detect('index.html', '<p>hi</p>'), 'text/html');
  assert.equal(detect('page.HTM', '<p>hi</p>'), 'text/html');
  assert.equal(detect('data.json', '{"a": [1, 2]}'), 'text/x-json');
  assert.equal(detect('table.csv', 'a,b\n1,2\n3,4'), 'text/csv');
  assert.equal(detect('table.tsv', 'a\tb\n1\t2\n3\t4'), 'text/csv');
  assert.equal(detect('tool.py', 'print(1)'), 'text/x-py');
  assert.equal(detect('app.ts', 'const a = 1;'), 'text/x-js');
  assert.equal(detect('main.rs', 'fn main() {}'), 'text/x-clike');
  assert.equal(detect('run.sh', 'echo hi'), 'text/x-sh');
  assert.equal(detect('readme.txt', 'just words'), 'text/plain');
  assert.equal(detect('message.txt', ''), 'text/plain');
});

test('a name that says more than the text bears out is not believed', () => {
  assert.equal(detect('data.json', '{"a": '), 'text/plain', 'not JSON');
  assert.equal(detect('data.json', '42'), 'text/plain', 'a bare number is not a document');
  assert.equal(detect('table.csv', 'one line only'), 'text/plain');
  assert.equal(detect('table.csv', 'a,b\n1,2,3\n4'), 'text/plain', 'rows of different widths');
});

test('without a name that helps, the text itself says what it is', () => {
  assert.equal(detect('message.txt', '#!/bin/bash\necho hi'), 'text/x-sh');
  assert.equal(detect('message.txt', '#!/usr/bin/env python3\nprint(1)'), 'text/x-py');
  assert.equal(detect('message.txt', '#!/usr/bin/env node\nconsole.log(1)'), 'text/x-js');
  assert.equal(detect('message.txt', '<!DOCTYPE html><title>x</title>'), 'text/html');
  assert.equal(detect('message.txt', '\n  <html lang="en"><body>'), 'text/html');
  assert.equal(detect('message.txt', '{"a":1}'), 'text/x-json');
  assert.equal(detect('message.txt', ' [1, 2, 3] '), 'text/x-json');
  assert.equal(detect('message.txt', 'name,age\nAda,36\nGrace,45'), 'text/csv');
  assert.equal(detect('message.txt', 'name;age\nAda;36\nGrace;45'), 'text/csv');
});

test('ordinary prose, and marks in the middle, stay plain', () => {
  assert.equal(detect('message.txt', 'hello, world\nbye'), 'text/plain', 'a comma is not a table');
  assert.equal(detect('message.txt', 'if a<b and the <html> tag is mentioned'), 'text/plain');
  assert.equal(detect('message.txt', 'see <!DOCTYPE html> in the middle'), 'text/plain');
  assert.equal(detect('message.txt', '42'), 'text/plain');
  assert.equal(detect('message.txt', '"quoted"'), 'text/plain');
  assert.equal(detect('message.txt', '# a heading\n- a list'), 'text/plain', 'the plain drawer already sets these marks');
});

test('what it answers is always a type the header accepts, whatever it is given', () => {
  const header = /^[A-Za-z0-9_.+-]+\/[A-Za-z0-9_.+-]+$/;
  for (const name of ['', 'a', '.md', 'x.md.exe', 'ü.json', 'a'.repeat(5000) + '.html', 'x.\u0000json', '../../etc/passwd'])
    for (const text of ['', '{}', '<html>', 'a,b\n1,2', '\u0000\u0001', 'x'.repeat(100)]) {
      const mime = detect(name, text);
      assert.match(mime, header, `${JSON.stringify(name.slice(0, 20))} ${JSON.stringify(text.slice(0, 20))}`);
      assert.ok(mime.length <= 80);
    }
});

test('only the start of a big text is looked at', () => {
  const big = '{"a":1}' + ' '.repeat(5_000_000);
  const t = Date.now();
  detect('message.txt', big);
  assert.ok(Date.now() - t < 500, 'bounded work');
  assert.equal(detect('data.json', '[' + '1,'.repeat(MAX_SAMPLE) + '1]'), 'text/plain', 'a document longer than the sample is not parsed whole, so is plain');
});

test('which drawer a type goes to; a type not known is plain text', () => {
  assert.equal(drawerOf('text/plain'), 'text');
  assert.equal(drawerOf('text/markdown'), 'text');
  assert.equal(drawerOf('text/html'), 'html');
  assert.equal(drawerOf('text/csv'), 'csv');
  assert.equal(drawerOf('text/x-json'), 'json');
  assert.equal(drawerOf('text/x-py'), 'py');
  assert.equal(drawerOf('text/x-js'), 'js');
  assert.equal(drawerOf('text/x-clike'), 'clike');
  assert.equal(drawerOf('text/x-sh'), 'sh');
  for (const odd of ['text/x-unknown', 'text/html; charset=x', 'application/javascript', 'TEXT/HTML', '', 'text/'])
    assert.equal(drawerOf(odd), 'text', odd);
});

test('code with no name and no first line is told by its shape', () => {
  assert.equal(detect('message.txt', 'import os\n\ndef main(x):\n    print(x)\n    return os.getcwd()\n'), 'text/x-py');
  assert.equal(detect('message.txt', 'const a = 1;\nlet b = () => a + 1;\nconsole.log(b());\n'), 'text/x-js');
  assert.equal(detect('message.txt', 'function f(a) {\n  return a * 2;\n}\nconst x = f(2);\n'), 'text/x-js');
  assert.equal(detect('message.txt', '#include <stdio.h>\n\nint main(void) {\n  printf("hi");\n  return 0;\n}\n'), 'text/x-clike');
  assert.equal(detect('message.txt', 'fn main() {\n    let x = 5;\n    println!("{}", x);\n}\n'), 'text/x-clike');
  assert.equal(detect('message.txt', 'cd /tmp\nexport A=1\nif [ -n "$A" ]; then\n  echo $A\nfi\n'), 'text/x-sh');
});

test('prose, and too little of anything, is never taken for code', () => {
  for (const prose of [
    'I will let x = 5 be the answer, and then we import the data tomorrow.',
    'Dear Ada,\nthank you for the note. Let me know if the function of the group changes.\nBest,\nGrace',
    'print("hi")', 'const a = 1;', 'def f(x):', 'echo hi',
    'The class starts at 9; bring a pen. If it rains, we move indoors. Then we go for lunch.',
    '- buy milk\n- return the book\n- cd to the shop',
  ]) assert.equal(detect('message.txt', prose), 'text/plain', prose);
  assert.equal(guessLang('hello world'), null);
  assert.equal(guessLang(''), null);
});

test('the guess is bounded work, whatever it is given', () => {
  const t = Date.now();
  guessLang('const a = 1;\n'.repeat(500_000));
  guessLang('x'.repeat(5_000_000));
  guessLang('\n'.repeat(2_000_000));
  assert.ok(Date.now() - t < 1500, 'bounded: ' + (Date.now() - t) + ' ms');
  assert.equal(guessLang('const a = 1;\nlet b = 2;\nvar c = 3;\n'.repeat(1000)), 'js');
});

test('typeOf gives the type to broadcast: what is text is looked at, anything else is left as it is', () => {
  const bytes = (t: string) => new TextEncoder().encode(t);
  assert.equal(typeOf('tool.py', 'text/plain', bytes('print(1)')), 'text/x-py');
  assert.equal(typeOf('data', 'application/json', bytes('{"a": 1, "b": 2}')), 'text/x-json');
  assert.equal(typeOf('run', 'application/octet-stream', bytes('echo hi')), 'application/octet-stream', 'not text by its name');
  assert.equal(typeOf('run.sh', 'application/octet-stream', bytes('echo hi')), 'text/x-sh');
  assert.equal(typeOf('photo.jpg', 'image/jpeg', bytes('{"a": 1}')), 'image/jpeg');
  assert.equal(typeOf('message.txt', 'text/plain', bytes('hello there')), 'text/plain');
});

test('typeOf reads only the start of a large text, and always returns a type the header allows', () => {
  const big = new Uint8Array(20_000_000).fill(97);
  const t = Date.now();
  assert.equal(typeOf('big.txt', 'text/plain', big), 'text/plain');
  assert.ok(Date.now() - t < 500, 'bounded: ' + (Date.now() - t) + ' ms');
  const huge = new TextEncoder().encode('{"a": "' + 'x'.repeat(MAX_SAMPLE) + '"}');
  assert.equal(typeOf('d.json', 'application/json', huge), 'text/plain', 'too large to be checked as JSON');
  for (const m of ['text/plain', 'text/x-json', 'text/x-py']) assert.match(m, /^[A-Za-z0-9_.+-]+\/[A-Za-z0-9_.+-]+$/);
});
