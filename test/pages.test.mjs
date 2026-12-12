import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const swiftc = process.platform === 'darwin' && spawnSync('swiftc', ['--version']).status === 0;

// The iOS page renderer, checked where Apple's PDF frameworks are (a Mac): pages of a PDF drawn at a size, and everything that is not
// a whole, plain PDF within bounds refused.
test('the iOS page renderer draws pages at the size asked for and refuses what is not a whole PDF', { skip: !swiftc && 'needs swiftc on a Mac' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'steganoscope-pages-')), exe = join(dir, 'pages');
  execFileSync('swiftc', ['-O', '-o', exe, 'app/modules/steganoscope-pages/ios/Pages.swift', 'test/pages/main.swift'], { cwd: root, stdio: 'pipe' });
  const r = spawnSync(exe, [], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
