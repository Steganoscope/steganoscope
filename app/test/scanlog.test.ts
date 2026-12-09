import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScanLog } from '../src/lib/scanlog.ts';

test('a line for each code, with its unit and symbol, and the events between', () => {
  const log = new ScanLog();
  log.scan(1000, 'STGD01F33/0123456789abcdef/3/2100/140/ABC', 'progress');
  log.scan(1066, 'https://example.com', '-');
  log.event(2000, 'complete');
  assert.equal(log.count, 3);
  assert.equal(log.text(), 'ms,event,chars,unit,seed,status\n0,code,41,3,140,progress\n66,code,19,,,-\n1000,complete,,,,\n');
  assert.equal(log.dirty, false);
});

test('how long the user waited is written as a line of its own', () => {
  const log = new ScanLog();
  log.measure(1000, 'look', 2345.6);
  log.measure(1500, 'wait', 800);
  assert.deepEqual(log.text().trim().split('\n'), ['ms,event,chars,unit,seed,status', '0,look,2346,,,', '500,wait,800,,,']);
});
