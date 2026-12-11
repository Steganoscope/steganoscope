import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const swiftc = process.platform === 'darwin' && spawnSync('swiftc', ['--version']).status === 0;
const mod = 'app/modules/steganoscope-video/ios';
const build = () => {
  const dir = mkdtempSync(join(tmpdir(), 'steganoscope-video-')), exe = join(dir, 'video');
  const r = spawnSync('swiftc', ['-O', '-o', exe, `${mod}/VideoCodec.swift`, 'test/video/main.swift'], { cwd: root, encoding: 'utf8' });
  return { exe, r };
};

// The iOS encoder, checked where Apple's video frameworks are (a Mac): a clip made here is read, made small and cut into groups.
test('the iOS encoder makes groups of a clip and refuses what it cannot make', { skip: !swiftc && 'needs swiftc on a Mac' }, () => {
  const { exe, r: compiled } = build();
  assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
  const r = spawnSync(exe, [], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

// What the system says is going away is not used: the encoder compiles with no deprecation warning.
test('the iOS encoder uses no deprecated call', { skip: !swiftc && 'needs swiftc on a Mac' }, () => {
  const { r } = build();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const warnings = r.stderr.split('\n').filter(line => /VideoCodec\.swift:\d+:\d+: warning:/.test(line));
  assert.deepEqual(warnings, []);
});
