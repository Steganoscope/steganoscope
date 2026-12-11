import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultClosed, foldable, foldsOf, MAX_FOLDS, toggleAll, view } from '../src/lib/fold.ts';
import { highlight, prettyJson } from '../src/lib/highlight.ts';
import { shown, type Span } from '../src/lib/markup.ts';

const plain = (text: string): Span[] => [{ text, bold: false, italic: false, accent: false, scale: 1, mono: true }];
const lines = (spans: Span[]) => shown(spans).split('\n');
const json = (value: unknown) => highlight(prettyJson(JSON.stringify(value))!, 'json');

test('only formats that nest are folded', () => {
  for (const name of ['json', 'xml', 'ini', 'yaml', 'python', 'javascript', 'typescript', 'c', 'cpp', 'java', 'go', 'rust', 'swift', 'kotlin', 'ruby', 'lua', 'bash', 'css'])
    assert.ok(foldable(name), name);
  for (const name of ['text', 'csv', 'html', 'sql', 'nonsense']) assert.ok(!foldable(name), name);
});

test('JSON folds where it nests, with what is inside said in words', () => {
  const spans = json({ users: [{ id: 1, name: 'Ada' }, { id: 2 }, { id: 3 }], meta: { a: 1, b: 2 }, count: 3 });
  const folds = foldsOf(spans, 'json');
  const text = lines(spans);
  const at = (needle: string) => text.findIndex(l => l.includes(needle));
  const users = folds.find(f => f.start === at('"users"'))!, meta = folds.find(f => f.start === at('"meta"'))!, root = folds.find(f => f.start === 0)!;
  assert.equal(users.label, '3 items');
  assert.equal(meta.label, '2 keys');
  assert.equal(root.depth, 0);
  assert.equal(users.depth, 1);
  assert.equal(folds.find(f => f.start === at('"id": 1') - 1)?.depth, 2);
  assert.equal(folds.some(f => f.start === at('"count"')), false, 'a line that opens nothing is not a fold');
});

test('opened to the first level: the outermost block open, what is nested in it folded', () => {
  const spans = json({ users: [{ id: 1 }, { id: 2 }, { id: 3 }], meta: { a: 1, b: 2 }, count: 3 });
  const folds = foldsOf(spans, 'json');
  const shownNow = lines(view(spans, folds, defaultClosed(folds)).spans);
  assert.deepEqual(shownNow, ['{', '  "users": [ 3 items ],', '  "meta": { 2 keys },', '  "count": 3', '}']);
  // everything opened is the text as it was
  assert.equal(shown(view(spans, folds, new Set()).spans), shown(spans));
});

test('a fold opened shows the next level folded, as the way down one level at a time', () => {
  const spans = json({ users: [{ id: 1 }, { id: 2 }], count: 2 });
  const folds = foldsOf(spans, 'json');
  const closed = defaultClosed(folds);
  closed.delete(folds.find(f => f.label === '2 items')!.start);
  const now = lines(view(spans, folds, closed).spans);
  assert.equal(now[1], '  "users": [');
  assert.ok(now.some(l => /\{ 1 key \}/.test(l)), now.join('|'));
});

test('a bracket inside a string or a comment is not a bracket', () => {
  const code = ['function f() {', '  const s = "}";', '  // } not here', '  return s;', '}'].join('\n');
  const folds = foldsOf(highlight(code, 'javascript'), 'javascript');
  assert.deepEqual(folds.map(f => [f.start, f.depth]), [[0, 0]]);
  assert.equal(folds[0].label, '3 lines');
});

test('blocks of brace languages fold, one-line blocks do not, and an else keeps its own line', () => {
  const code = ['if (x) {', '  a();', '  b();', '} else {', '  c();', '  d();', '}', 'const o = { p: 1 };'].join('\n');
  const spans = highlight(code, 'javascript');
  const folds = foldsOf(spans, 'javascript');
  assert.deepEqual(folds.map(f => f.start), [0, 3]);
  assert.equal(shown(view(spans, folds, new Set([0, 3])).spans), ['if (x) { 2 lines', '} else { 2 lines }', 'const o = { p: 1 };'].join('\n'));
});

test('a fold that has a closing line only takes it in', () => {
  const code = 'f({\n  a: 1,\n  b: 2,\n});';
  const spans = highlight(code, 'javascript');
  const folds = foldsOf(spans, 'javascript');
  assert.equal(shown(view(spans, folds, new Set([0])).spans), 'f({ 2 lines });');
});

test('indented blocks fold, to the last line that is in them', () => {
  const code = ['class A:', '    def f(self):', '        x = 1', '', '        return x', '', '    def g(self):', '        pass', '', 'print(A)'].join('\n');
  const spans = highlight(code, 'python');
  const folds = foldsOf(spans, 'python');
  assert.deepEqual(folds.map(f => [f.start, f.hideTo, f.depth]), [[0, 7, 0], [1, 4, 1], [6, 7, 1]]);
  assert.equal(shown(view(spans, folds, new Set([1, 6])).spans), ['class A:', '    def f(self): 3 lines', '', '    def g(self): 1 line', '', 'print(A)'].join('\n'));
});

test('YAML folds by its indents, and a list item with keys under it folds', () => {
  const yaml = ['services:', '  web:', '    image: a', '    ports:', '      - 80', '  db:', '    image: b', 'version: 1'].join('\n');
  const folds = foldsOf(highlight(yaml, 'yaml'), 'yaml');
  assert.deepEqual(folds.map(f => f.start), [0, 1, 3, 5]);
});

test('XML folds by its tags, counts the elements inside, and leaves one-line elements alone', () => {
  const xml = ['<library>', '  <book id="1">', '    <title>Dune</title>', '    <year>1965</year>', '  </book>', '  <book id="2"/>', '  <!-- a </book> in a comment -->', '</library>'].join('\n');
  const spans = highlight(xml, 'xml');
  const folds = foldsOf(spans, 'xml');
  assert.deepEqual(folds.map(f => [f.start, f.label]), [[0, '2 children'], [1, '2 children']]);
  assert.equal(shown(view(spans, folds, new Set([1])).spans).split('\n')[1], '  <book id="1"> 2 children </book>');
});

test('sections of an INI or TOML file fold to the next section', () => {
  const ini = ['[server]', 'host = a', 'port = 1', '', '[client]', 'name = b'].join('\n');
  const folds = foldsOf(highlight(ini, 'ini'), 'ini');
  assert.deepEqual(folds.map(f => [f.start, f.hideTo]), [[0, 2], [4, 5]]);
});

test('what a folded view says of its lines, for drawing and tapping', () => {
  const spans = json({ a: [1, 2], b: 3 });
  const folds = foldsOf(spans, 'json');
  const v = view(spans, folds, defaultClosed(folds));
  assert.deepEqual(v.rows.map(r => r.line), [0, 1, 5, 6]);
  assert.equal(v.rows[1].fold, folds.findIndex(f => f.start === 1));
  assert.equal(v.rows[0].fold, 0);
  assert.equal(v.rows[2].fold, -1);
  const text = shown(v.spans);
  v.starts.forEach((at, i) => assert.equal(text.slice(at).split('\n')[0], text.split('\n')[i]));
});

test('the button folds to the first level when anything is open, and opens everything when it is folded', () => {
  const spans = json({ a: [1], b: { c: 2 } });
  const folds = foldsOf(spans, 'json');
  assert.deepEqual([...toggleAll(folds, new Set())].sort(), [...defaultClosed(folds)].sort());
  assert.equal(toggleAll(folds, defaultClosed(folds)).size, 0);
  assert.equal(toggleAll([], new Set()).size, 0);
});

test('text that is not whole or well made never throws, and does not fold what it cannot match', () => {
  for (const code of ['}', '{', '{{{{', ']]}}', '"', '/*', '<a><b></a>', '<', '[', '\n\n\n', '']) {
    for (const name of ['json', 'javascript', 'xml', 'python', 'ini']) {
      const spans = plain(code), folds = foldsOf(spans, name);
      assert.doesNotThrow(() => view(spans, folds, defaultClosed(folds)));
    }
  }
  assert.deepEqual(foldsOf(plain('a {\n b\n'), 'javascript'), []);
});

test('a text with more folds than the limit is not folded', () => {
  const many = Array.from({ length: MAX_FOLDS + 5 }, (_, i) => `{\n"k${i}": 1\n}`).join('\n');
  assert.deepEqual(foldsOf(plain(many), 'javascript'), []);
});

test('a text nested far deeper than it is read is not folded, and takes no time', () => {
  const deep = '{'.repeat(5000) + '\n' + '}'.repeat(5000);
  const began = Date.now();
  assert.deepEqual(foldsOf(plain(deep), 'json'), []);
  assert.ok(Date.now() - began < 1000);
});
