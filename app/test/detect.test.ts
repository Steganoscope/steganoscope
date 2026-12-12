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
  assert.equal(detect('tool.py', 'print(1)'), 'text/x-python');
  assert.equal(detect('app.ts', 'const a = 1;'), 'text/x-typescript');
  assert.equal(detect('main.rs', 'fn main() {}'), 'text/x-rust');
  assert.equal(detect('run.sh', 'echo hi'), 'text/x-bash');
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
  assert.equal(detect('message.txt', '#!/bin/bash\necho hi'), 'text/x-bash');
  assert.equal(detect('message.txt', '#!/usr/bin/env python3\nprint(1)'), 'text/x-python');
  assert.equal(detect('message.txt', '#!/usr/bin/env node\nconsole.log(1)'), 'text/x-javascript');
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
  assert.equal(drawerOf('text/x-python'), 'python');
  assert.equal(drawerOf('text/x-javascript'), 'javascript');
  assert.equal(drawerOf('text/x-cpp'), 'cpp');
  assert.equal(drawerOf('text/x-java'), 'java');
  assert.equal(drawerOf('text/x-bash'), 'bash');
  for (const odd of ['text/x-unknown', 'text/html; charset=x', 'application/javascript', 'TEXT/HTML', '', 'text/'])
    assert.equal(drawerOf(odd), 'text', odd);
});

test('code with no name and no first line is told by its shape', () => {
  assert.equal(detect('message.txt', 'import os\n\ndef main(x):\n    print(x)\n    return os.getcwd()\n'), 'text/x-python');
  assert.equal(detect('message.txt', 'const a = 1;\nlet b = () => a + 1;\nconsole.log(b());\n'), 'text/x-javascript');
  assert.equal(detect('message.txt', 'function f(a) {\n  return a * 2;\n}\nconst x = f(2);\n'), 'text/x-javascript');
  assert.equal(detect('message.txt', '#include <stdio.h>\n\nint main(void) {\n  printf("hi");\n  return 0;\n}\n'), 'text/x-c');
  assert.equal(detect('message.txt', 'fn main() {\n    let x = 5;\n    println!("{}", x);\n}\n'), 'text/x-rust');
  assert.equal(detect('message.txt', 'cd /tmp\nexport A=1\nif [ -n "$A" ]; then\n  echo $A\nfi\n'), 'text/x-bash');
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
  assert.equal(guessLang('const a = 1;\nlet b = 2;\nvar c = 3;\n'.repeat(1000)), 'javascript');
});

test('typeOf gives the type to broadcast: what is text is looked at, anything else is left as it is', () => {
  const bytes = (t: string) => new TextEncoder().encode(t);
  assert.equal(typeOf('tool.py', 'text/plain', bytes('print(1)')), 'text/x-python');
  assert.equal(typeOf('data', 'application/json', bytes('{"a": 1, "b": 2}')), 'text/x-json');
  assert.equal(typeOf('run', 'application/octet-stream', bytes('echo hi')), 'application/octet-stream', 'not text by its name');
  assert.equal(typeOf('run.sh', 'application/octet-stream', bytes('echo hi')), 'text/x-bash');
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
  for (const m of ['text/plain', 'text/x-json', 'text/x-python']) assert.match(m, /^[A-Za-z0-9_.+-]+\/[A-Za-z0-9_.+-]+$/);
});

test('names of YAML, settings files and XML give their types', () => {
  assert.equal(detect('ci.yaml', 'a: 1'), 'text/x-yaml');
  assert.equal(detect('ci.yml', 'a: 1'), 'text/x-yaml');
  assert.equal(detect('Cargo.toml', '[package]\nname = "x"'), 'text/x-toml');
  for (const name of ['a.ini', 'a.cfg', 'a.conf', 'a.properties']) assert.equal(detect(name, 'a=1'), 'text/x-ini', name);
  for (const name of ['a.xml', 'Info.plist', 'a.xsd', 'feed.rss']) assert.equal(detect(name, '<a/>'), 'text/x-xml', name);
});

test('without a name, YAML, settings and XML are told by their start or their shape', () => {
  assert.equal(detect('message.txt', '<?xml version="1.0"?>\n<a/>'), 'text/x-xml');
  assert.equal(detect('message.txt', '  <?xml version="1.0"?><a/>'), 'text/x-xml');
  assert.equal(detect('message.txt', '---\nname: x\n'), 'text/x-yaml');
  assert.equal(detect('message.txt', 'name: x\nversion: 1\nitems:\n  - a\n  - b\nok: true'), 'text/x-yaml');
  assert.equal(detect('message.txt', '[server]\nhost = "a"\nport = 80\n'), 'text/x-ini');
  assert.equal(detect('message.txt', '# c\nname: x\nversion: 1\nplatform: ios\nok: true'), 'text/x-yaml');
});

test('notes that only have colons in them, and too little of anything, stay plain', () => {
  assert.equal(detect('message.txt', 'Agenda: budget\nTime: 5pm\nPlace: the office'), 'text/plain');
  assert.equal(detect('message.txt', 'Dear Sam,\nNote: bring food.\nThanks: you.\nSee you soon, and: bring a coat\nLove'), 'text/plain');
  assert.equal(detect('message.txt', 'name: x'), 'text/plain');
  assert.equal(detect('message.txt', '[1] first\n[2] second\nsome words'), 'text/plain');
  assert.equal(detect('message.txt', 'a < b and b > c'), 'text/plain');
  assert.equal(detect('message.txt', '---'), 'text/plain');
});

test('what is text includes the types these files go by, and the drawers they go to', () => {
  assert.ok(typeOf('a.xml', 'application/xml', new TextEncoder().encode('<a/>')) === 'text/x-xml');
  assert.equal(typeOf('a.yaml', 'application/octet-stream', new TextEncoder().encode('a: 1')), 'text/x-yaml');
  assert.equal(typeOf('a.toml', 'application/toml', new TextEncoder().encode('a = 1')), 'text/x-toml');
  assert.equal(typeOf('a.yaml', 'application/x-yaml', new TextEncoder().encode('a: 1')), 'text/x-yaml');
  assert.equal(drawerOf('text/x-yaml'), 'yaml');
  assert.equal(drawerOf('text/x-toml'), 'ini');
  assert.equal(drawerOf('text/x-ini'), 'ini');
  assert.equal(drawerOf('text/x-xml'), 'xml');
});

test('the new guesses are bounded work, and always give a type the header accepts', () => {
  const header = /^[A-Za-z0-9_.+-]+\/[A-Za-z0-9_.+-]+$/, t = Date.now();
  for (const text of ['a: 1\n'.repeat(100_000), '- '.repeat(100_000), '[a]\nb = 1\n'.repeat(50_000), '<?xml'.repeat(50_000), ':'.repeat(200_000), '\n'.repeat(200_000)])
    assert.match(detect('message.txt', text), header);
  assert.ok(Date.now() - t < 3000, 'linear work: ' + (Date.now() - t) + ' ms');
});

test('longer code, where most lines are nesting and arguments, is still told by the lines that show a language', () => {
  const python = '# cli/main.py\n\nimport argparse\n\nfrom cli import create_key, run_workflow\n\n\ndef main() -> None:\n    parser = argparse.ArgumentParser(\n        prog="x", description="y"\n    )\n    subparsers = parser.add_subparsers(dest="command", required=True)\n\n    create_key.add_subparser(subparsers)\n    run_workflow.add_subparser(subparsers)\n\n    args = parser.parse_args()\n    args.handler(args)\n\n\nif __name__ == "__main__":\n    main()\n';
  assert.equal(detect('message.txt', python), 'text/x-python');
  assert.equal(guessLang('import os\nimport sys\n\ndef run(a: int, b: str = "x") -> int:\n    return a\n'), 'python');
  assert.equal(guessLang('async def a() -> int:\n    return 1\n\nasync def b() -> int:\n    return 2\n'), 'python');
  const java = 'package com.example;\n\nimport java.util.List;\n\npublic class Main {\n    public static void main(String[] args) {\n        List<String> xs = List.of("a");\n        for (String x : xs) {\n            System.out.println(x);\n        }\n    }\n}\n';
  assert.equal(detect('message.txt', java), 'text/x-java');
});

test('a few lines in a long text that look like code do not make it code', () => {
  const prose = 'Hi all,\nthe meeting moved to Tuesday.\nPlease bring your notes.\nIf you can:\nwait for the email first.\nFor now:\nkeep the old plan.\nWith luck:\nwe finish early.\nThe agenda is below.\nBudget review\nHiring\nOffice move\nThanks,\nSam\n';
  assert.equal(detect('message.txt', prose), 'text/plain');
  assert.equal(detect('message.txt', 'import the data\nfrom now on we meet at nine\n' + 'and then we all go home.\n'.repeat(20)), 'text/plain');
});

test('names of more languages give their types', () => {
  const by: Record<string, string> = {
    'q.sql': 'text/x-sql', 's.css': 'text/x-css', 'i.php': 'text/x-php', 'a.rb': 'text/x-ruby', 'Rakefile.rake': 'text/x-ruby', 'a.lua': 'text/x-lua',
    'a.pl': 'text/x-perl', 'a.pm': 'text/x-perl', 'a.r': 'text/x-r', 'a.R': 'text/x-r', 'main.dart': 'text/x-dart', 'a.cxx': 'text/x-cpp', 'a.hxx': 'text/x-cpp',
  };
  for (const [name, mime] of Object.entries(by)) assert.equal(detect(name, 'x'), mime, name);
});

test('the first line of a script, or a PHP tag, says which language it is', () => {
  assert.equal(detect('message.txt', '#!/usr/bin/env ruby\nputs 1'), 'text/x-ruby');
  assert.equal(detect('message.txt', '#!/usr/bin/perl -w\nprint 1;'), 'text/x-perl');
  assert.equal(detect('message.txt', '#!/usr/bin/env lua\nprint(1)'), 'text/x-lua');
  assert.equal(detect('message.txt', '#!/usr/bin/env Rscript\nprint(1)'), 'text/x-r');
  assert.equal(detect('message.txt', '#!/usr/bin/env php\n<?php echo 1;'), 'text/x-php');
  assert.equal(detect('message.txt', '<?php\necho 1;'), 'text/x-php');
  assert.equal(detect('message.txt', '  <?php echo "hi";'), 'text/x-php');
});

test('code of the added languages with no name and no first line is told by its shape', () => {
  assert.equal(detect('message.txt', 'SELECT a, b\nFROM t\nWHERE a > 1\nORDER BY b;'), 'text/x-sql');
  assert.equal(detect('message.txt', "insert into users (name) values ('a');\nupdate users set name = 'b' where id = 1;"), 'text/x-sql');
  assert.equal(detect('message.txt', '.box {\n  color: red;\n  margin: 0 auto;\n}\n@media (max-width: 10px) {\n  .box { display: none; }\n}'), 'text/x-css');
  assert.equal(detect('message.txt', 'class Dog < Animal\n  attr_accessor :name\n  def bark\n    puts "woof"\n  end\nend\nrequire "json"'), 'text/x-ruby');
  assert.equal(detect('message.txt', 'local t = {}\nfunction t.add(a, b)\n  return a + b\nend\nlocal x = t.add(1, 2)'), 'text/x-lua');
  assert.equal(detect('message.txt', 'use strict;\nuse warnings;\nmy $x = 1;\nsub f {\n  print "a";\n}'), 'text/x-perl');
  assert.equal(detect('message.txt', 'library(dplyr)\nx <- c(1, 2, 3)\ny <- mean(x)\nf <- function(a) a + 1'), 'text/x-r');
  assert.equal(detect('message.txt', "import 'package:flutter/material.dart';\n\nvoid main() {\n  runApp(MyApp());\n}\n@override\nWidget build(BuildContext c) {\n  return Text('hi');\n}"), 'text/x-dart');
});

test('words that open lines in ordinary writing are not taken for SQL, CSS or the others', () => {
  for (const prose of [
    'Select a seat near the front.\nFrom here we walk to the station.\nWhere are the keys?\nUpdate me when you know.\nOrder the cake early.',
    'Hi,\nthe end of the line is near.\nlocal shops are open.\nfunction rooms can be booked.\nsub total is below.\nuse the side door.\nmy dog is fine.',
    'color: red\nmargin of error: 3',
  ]) assert.equal(detect('message.txt', prose), 'text/plain', prose);
});

test('which drawer the added types go to', () => {
  for (const kind of ['sql', 'css', 'php', 'ruby', 'lua', 'perl', 'r', 'dart']) assert.equal(drawerOf(`text/x-${kind}`), kind);
});

test('a document is sent under its document type, found from its name when the phone says too little', () => {
  const pdf = new TextEncoder().encode('%PDF-1.7');
  assert.equal(typeOf('a.pdf', 'application/octet-stream', pdf), 'application/pdf');
  assert.equal(typeOf('a.docx', '', pdf), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(typeOf('a.pdf', 'application/x-pdf', pdf), 'application/pdf');
  assert.equal(typeOf('a.zip', 'application/zip', pdf), 'application/zip');
});
