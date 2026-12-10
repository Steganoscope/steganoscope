import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markup, shown, GAP } from '../src/lib/markup.ts';

const texts = (s: string) => markup(s).map(x => x.text);

test('plain text is shown as it is, a blank line between paragraphs as a small gap', () => {
  assert.equal(shown(markup('one\ntwo')), 'one\ntwo');
  const gap = markup('one\n\n\ntwo');
  assert.equal(shown(gap), 'one\n\ntwo');
  assert.deepEqual(gap.map(x => [x.text, x.scale]), [['one', 1], ['\n', 1], ['\n', GAP], ['two', 1]]);
  assert.equal(shown(markup('\n\none\n\n')), 'one');
  assert.equal(shown(markup('')), '');
});

test('a heading is larger, bold and marked, and its marks are not shown', () => {
  const [head, , body] = markup('## Saturday\nMeet at nine');
  assert.deepEqual([head.text, head.bold, head.accent, head.scale > 1], ['Saturday', true, true, true]);
  assert.deepEqual([body.text, body.bold, body.scale], ['Meet at nine', false, 1]);
  assert.equal(shown(markup('#nospace')), '#nospace');
});

test('a list item has a bullet, and its dash is not shown', () => {
  const spans = markup('Bring:\n- tickets\n* a jacket');
  assert.equal(shown(spans), 'Bring:\n•  tickets\n•  a jacket');
  assert.equal(spans.filter(x => x.accent).length, 2);
});

test('bold and italic come in pairs of marks on one line, and stand out without showing them', () => {
  const spans = markup('Meet at the **station** at 9 and the *blue* flask');
  assert.equal(shown(spans), 'Meet at the station at 9 and the blue flask');
  assert.deepEqual(spans.filter(x => x.bold).map(x => x.text), ['station']);
  assert.deepEqual(spans.filter(x => x.italic).map(x => x.text), ['blue']);
});

test('marks that do not pair up are shown as they are', () => {
  for (const line of ['a ** b', '**open', '2 * 3 * 4', 'x*', '* ', 'one **two\nthree** four', '5 ** 2 ** 3']) assert.equal(shown(markup(line)), line);
  assert.deepEqual(texts('a **b'), ['a **b']);
});

test('whatever the text, nothing is lost but marks', () => {
  let seed = 3;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const bits = ['a', 'bc', ' ', '\n', '**', '*', '#', '# ', '- ', '字', '🦊', '\t', 'x y'];
  for (let round = 0; round < 500; round++) {
    const text = Array.from({ length: 1 + Math.floor(random() * 40) }, () => bits[Math.floor(random() * bits.length)]).join('');
    const out = shown(markup(text)), letters = (t: string) => t.replace(/[\s*#\-•]/g, '');
    assert.equal(letters(out), letters(text), JSON.stringify(text));
  }
});
