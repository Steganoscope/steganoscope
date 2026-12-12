import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SendLog } from '../src/lib/sendlog.ts';

test('a line for each thing a broadcast did, with the clock it happened at', () => {
  const log = new SendLog();
  log.add(1000, 'ready', 97000, 14, 'image/webp');
  log.add(1500, 'settings', 15, 700);
  log.add(2500, 'sent', 15);
  assert.equal(log.count, 3);
  assert.equal(log.text(), 'ms,event,a,b,c\n1000,ready,97000,14,image/webp\n1500,settings,15,700,\n2500,sent,15,,\n');
});

test('the file is kept up to date after every line, and nothing is kept when no log is active', () => {
  SendLog.active = null;
  SendLog.note('stop');
  const log = new SendLog(), written: string[] = [];
  log.sink = t => written.push(t);
  SendLog.active = log;
  SendLog.note('stop');
  SendLog.active = null;
  assert.equal(written.length, 1);
  assert.match(written[0], /^ms,event,a,b,c\n\d+,stop,,,\n$/);
});

test('whether a broadcast was signed, and if not why, is a line of its own', () => {
  const log = new SendLog();
  log.add(1000, 'signing', 1);
  log.add(2000, 'signing', 0, 'no keys module');
  assert.equal(log.text(), 'ms,event,a,b,c\n1000,signing,1,,\n2000,signing,0,no keys module,\n');
});
