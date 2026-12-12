import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DEPTH, MAX_HTML, MAX_SPANS, htmlSpans } from '../src/lib/html.ts';
import { shown } from '../src/lib/markup.ts';

const text = (html: string) => shown(htmlSpans(html));

test('headings, paragraphs, lists and the few marks of type are drawn', () => {
  const spans = htmlSpans('<h1>Title</h1><p>One <b>bold</b> and <i>slanted</i> and <code>code</code>.</p><ul><li>a</li><li>b</li></ul><ol><li>x</li><li>y</li></ol>');
  assert.equal(shown(spans), 'Title\nOne bold and slanted and code.\n•  a\n•  b\n1.  x\n2.  y');
  assert.equal(spans[0].bold && spans[0].accent && spans[0].scale > 1, true, 'a heading is large, bold and accented');
  assert.equal(spans.find(s => s.text === 'bold')?.bold, true);
  assert.equal(spans.find(s => s.text === 'slanted')?.italic, true);
  assert.equal(spans.find(s => s.text === 'code')?.mono, true);
  assert.equal(htmlSpans('<strong>s</strong><em>e</em>').map(s => [s.bold, s.italic]).join(';'), 'true,false;false,true');
});

test('a table is drawn as rows of cells', () => {
  assert.equal(text('<table><tr><th>Name</th><th>Age</th></tr><tr><td>Ada</td><td>36</td></tr></table>'), 'Name  │  Age\nAda  │  36');
  assert.equal(text('<table><thead><tr><td>a</td></tr></thead><tbody><tr><td>b</td></tr></tbody></table>'), 'a\nb');
});

test('entities are read, and what is not one stays as written', () => {
  assert.equal(text('<p>a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39; &#x41;&#66; &nbsp;f</p>'), 'a & b <c> "d" \'e\' AB  f');
  assert.equal(text('<p>&bogus; &#xZZ; &#99999999999; &#0; &amp</p>'), '&bogus; &#xZZ; &#99999999999; &#0; &amp');
});

test('everything that could run, load or ask is dropped, with what is inside it', () => {
  const evil = [
    '<script>PAYLOAD</script>', '<SCRIPT SRC=x>PAYLOAD</SCRIPT>', '<script>PAYLOAD', '<<script>PAYLOAD</script>', '<script <script>>PAYLOAD</script>',
    '<style>PAYLOAD{}</style>', '<iframe src="x">PAYLOAD</iframe>', '<object data=x>PAYLOAD</object>', '<embed src=x>', '<svg onload=PAYLOAD><script>PAYLOAD</script></svg>',
    '<math><mi>PAYLOAD</mi></math>', '<template>PAYLOAD</template>', '<noscript>PAYLOAD</noscript>', '<head><title>PAYLOAD</title></head>',
    '<form action=x><input value=PAYLOAD><textarea>PAYLOAD</textarea><button>PAYLOAD</button><select><option>PAYLOAD</option></select></form>',
    '<img src=x onerror=PAYLOAD>', '<a href="javascript:PAYLOAD">', '<p onclick="PAYLOAD">', '<!-- PAYLOAD -->', '<!-- <script>PAYLOAD</script> -->', '<![CDATA[PAYLOAD]]>',
    '<!--[if IE]>PAYLOAD<![endif]-->', '<?php PAYLOAD ?>', '<!DOCTYPE html PAYLOAD>', '<a title="<script>PAYLOAD</script>">x</a>', '<p title=\'>PAYLOAD\'>x</p>',
    '<link rel=stylesheet href=PAYLOAD>', '<meta http-equiv=refresh content="0;url=PAYLOAD">', '<base href=PAYLOAD>', '<video src=PAYLOAD>PAYLOAD</video>',
  ];
  for (const e of evil) for (const wrap of [(x: string) => x, (x: string) => `<p>a${x}b</p>`, (x: string) => `<b><i>${x}</i></b>`, (x: string) => `<ul><li>${x}</li></ul>`, (x: string) => `<table><tr><td>${x}</td></tr></table>`]) {
    const out = text(wrap(e));
    assert.ok(!out.includes('PAYLOAD'), `${e} -> ${out}`);
    assert.ok(!/[<>]\s*script/i.test(out), e);
  }
});

test('what is left of a link is its words, never its address', () => {
  assert.equal(text('<a href="https://example.com/x">see here</a>'), 'see here');
  assert.ok(htmlSpans('<a href="https://example.com/x">see here</a>').every(s => !s.link));
});

test('broken markup is read as far as it goes', () => {
  assert.equal(text('<p>one<p>two<b>bold</p>after'), 'one\ntwo' + 'bold\nafter'.replace('bold\n', 'bold\n'));
  assert.equal(text('<b>never closed'), 'never closed');
  assert.equal(text('a < b and c > d'), 'a < b and c > d');
  assert.equal(text('<'), '<');
  assert.equal(text('<p'), '', 'a tag that never ends is dropped');
  assert.equal(text('</p></b></nothing>x'), 'x');
  assert.equal(text('<p attr="never closed>text'), '');
  assert.equal(text(''), '');
});

test('size, depth and number of everything are bounded, and the work is linear', () => {
  const t = Date.now();
  assert.ok(htmlSpans('<div>'.repeat(200_000) + 'x').length <= MAX_SPANS, 'deep nesting');
  assert.equal(text('<b>'.repeat(MAX_DEPTH * 4) + 'deep').includes('deep'), true);
  assert.ok(text('<p ' + 'a="b" '.repeat(300_000) + '>x</p>').length <= MAX_HTML, 'a huge tag');
  assert.ok(text('<p title="' + 'x'.repeat(2_000_000) + '">y</p>').length <= MAX_HTML, 'a huge attribute');
  assert.ok(htmlSpans('<b>x</b>'.repeat(500_000)).length <= MAX_SPANS, 'many tags');
  assert.ok(htmlSpans('<table>' + '<tr><td>c</td></tr>'.repeat(200_000) + '</table>').length <= MAX_SPANS, 'an enormous table');
  assert.ok(text('x'.repeat(5_000_000)).length <= MAX_HTML, 'a long text');
  assert.ok(htmlSpans('&amp;'.repeat(2_000_000)).length <= MAX_SPANS);
  assert.ok(Date.now() - t < 4000, 'linear work: ' + (Date.now() - t) + ' ms');
});

test('well-formed pieces in any order never let what is dropped through, and any mess is bounded text', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const pieces = ['<script>PAYLOAD</script>', '<b>x</b>', '<p>t</p>', '<style>PAYLOAD</style>', '<a href="PAYLOAD">l</a>', '<!-- PAYLOAD -->', '<svg><script>PAYLOAD</script></svg>',
    'plain &amp; text ', '<ul><li>i</li></ul>', '<table><tr><td>c</td></tr></table>', '<iframe>PAYLOAD</iframe>', '<img src=PAYLOAD>', '<form><input value=PAYLOAD></form>', '<div>', '</div>', '<br>'];
  for (let i = 0; i < 300; i++) {
    let html = '';
    for (let n = rnd(40); n >= 0; n--) html += pieces[rnd(pieces.length)];
    const spans = htmlSpans(html);
    assert.ok(!shown(spans).includes('PAYLOAD'), html);
    assert.ok(spans.every(s => s.link === undefined));
  }
  const bits = ['<script>', '</script>', '<b>', '</b>', '<p>', '<ul>', '<li>', '<table>', '<td>', '&amp;', '&#', '<', '>', '"', "'", '<!--', '-->', 'text ', '<a href="', '</a>', '<svg>', '<style>', '=', ' '];
  for (let i = 0; i < 300; i++) {
    let html = '';
    for (let n = rnd(60); n >= 0; n--) html += bits[rnd(bits.length)];
    const spans = htmlSpans(html);
    assert.ok(spans.length <= MAX_SPANS);
    for (const s of spans) { assert.equal(typeof s.text, 'string'); assert.equal(s.link, undefined); }
  }
});
