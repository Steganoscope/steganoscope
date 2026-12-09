import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Stats } from '../src/lib/stats.ts';

test('counts codes that added something and those that did not, in fixed-width fields', () => {
  const s = new Stats();
  s.scan(0, null); // some other QR code
  for (let i = 0; i < 10; i++) s.scan(1000 + i * 100, { id: 'a', n: 8, len: 5600, rank: Math.min(i + 1, 8) });
  const line = s.live(1900)!;
  assert.match(line, /\s11\.1 codes\/s\s+8 got\s+2 seen\s+8\/\s+8/);
  s.scan(2000, { id: 'a', n: 8, len: 5600, rank: 8 });
  assert.equal(s.live(2000)!.length, line.length); // the text does not change width
});

test('goes quiet two seconds after the last code', () => {
  const s = new Stats();
  s.scan(0, { id: 'a', n: 4, len: 100, rank: 1 });
  assert.ok(s.live(1500));
  assert.equal(s.live(2500), null);
});
