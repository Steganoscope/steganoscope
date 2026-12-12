import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runUntilLogs } from '../scripts/detach.mjs';

const MARK = 'Logs for your project will appear below.';
const node = (code: string) => ({ command: process.execPath, args: ['-e', code] });
const quiet = { out: () => {}, err: () => {}, marker: MARK, grace: 50 };

test('a command that stays attached to a log stream is let go once the marker is printed', async () => {
  const { command, args } = node(`console.log('installing'); console.log(${JSON.stringify(MARK)}); setInterval(() => {}, 1000);`);
  const started = Date.now();
  assert.equal(await runUntilLogs(command, args, quiet), true);
  assert.ok(Date.now() - started < 5000, 'it must not wait for the stream to end');
});

test('the marker is found even when it arrives in two pieces', async () => {
  const { command, args } = node(`process.stdout.write('Logs for your pro'); setTimeout(() => { process.stdout.write('ject will appear below.\\n'); setInterval(() => {}, 1000); }, 100);`);
  assert.equal(await runUntilLogs(command, args, quiet), true);
});

test('what the command prints is passed on', async () => {
  const seen: string[] = [];
  const { command, args } = node(`console.log('hello'); console.log(${JSON.stringify(MARK)}); setInterval(() => {}, 1000);`);
  await runUntilLogs(command, args, { ...quiet, out: (text: string) => seen.push(text) });
  assert.match(seen.join(''), /hello/);
});

test('a command that ends well without the marker is a success, and one that fails is not', async () => {
  assert.equal(await runUntilLogs(node(`console.log('done')`).command, node(`console.log('done')`).args, quiet), true);
  assert.equal(await runUntilLogs(node(`process.exit(3)`).command, node(`process.exit(3)`).args, quiet), false);
});

test('a command that fails after the marker is still a failure', async () => {
  const { command, args } = node(`console.log(${JSON.stringify(MARK)}); process.exit(1);`);
  assert.equal(await runUntilLogs(command, args, { ...quiet, grace: 5000 }), false);
});
