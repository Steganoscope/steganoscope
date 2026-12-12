import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const swiftc = process.platform === 'darwin' && spawnSync('swiftc', ['--version']).status === 0;

// The iOS player's decoder, checked where Apple's audio frameworks are (a Mac): pieces of the three rungs, at three sample
// rates, played one after another through one SoundDecoder.
test('the iOS decoder plays pieces of every rung one after another', { skip: !swiftc && 'needs swiftc on a Mac' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'steganoscope-audio-')), exe = join(dir, 'audio');
  const mod = 'app/modules/steganoscope-audio/ios';
  execFileSync('swiftc', ['-O', '-o', exe, `${mod}/Shrink.swift`, `${mod}/SoundDecoder.swift`, 'test/audio/main.swift'], { cwd: root, stdio: 'pipe' });
  const r = spawnSync(exe, [], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
