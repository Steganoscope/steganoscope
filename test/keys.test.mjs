import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const swiftc = process.platform === 'darwin' && spawnSync('swiftc', ['--version']).status === 0;
const mod = 'app/modules/steganoscope-keys/ios';

// The iOS signing key, checked where CryptoKit is (a Mac): the Simulator has no Secure Enclave and gets a software key,
// a phone never does, and a key is kept between runs.
test('the iOS signing key signs with a software key on the Simulator only, and keeps it between runs', { skip: !swiftc && 'needs swiftc on a Mac' }, () => {
  const exe = join(mkdtempSync(join(tmpdir(), 'steganoscope-keys-')), 'keys');
  const compiled = spawnSync('swiftc', ['-O', '-o', exe, `${mod}/SigningKey.swift`, 'test/keys/main.swift'], { cwd: root, encoding: 'utf8' });
  assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
  const r = spawnSync(exe, [], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
