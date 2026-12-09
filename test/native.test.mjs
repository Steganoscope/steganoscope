import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spec } from './helpers/spec.mjs';

const root = new URL('..', import.meta.url).pathname;
const works = c => spawnSync(c, ['--version']).status === 0;
const cxx = ['c++', 'g++', 'clang++'].find(works), cc = ['cc', 'gcc', 'clang'].find(works);

const hex = s => Buffer.from(s).toString('hex') || '-';

// The spec's vectors, in the line format native/core/test.cpp reads.
function specVectors() {
  const { mask, base45, stream, sealed, containers: c } = spec.vectors;
  const opened = (container, f) => `open ${c.key} ${container} ${hex(f.name)} ${hex(f.mime)} ${f.bytes}`;
  const file = c.file.opened;
  return [
    `mask ${mask.seed} ${mask.n} ${mask.bits}`,
    ...base45.map(v => `base45 ${Buffer.from(v.text).toString('hex')} ${v.base45}`),
    `streamid ${stream.container} ${stream['stream-id']}`,
    `case spec ${stream.block}`,
    `container ${stream.container}`,
    ...stream.frames.map((f, i) => `frame ${i + 1} ${f}`),
    `keyid ${sealed.key} ${sealed['key-id']}`,
    `seal ${sealed.key} ${stream.container} ${sealed.container}`,
    `keyid ${c.key} ${c['sealed-file'].opened['key-id']}`,
    `seal ${c.key} ${c['sealed-file'].opened.inner} ${c['sealed-file'].container}`,
    `pack ${hex(file.name)} ${hex(file.mime)} ${file.bytes} ${c.file.container}`,
    opened(c.file.container, file),
    opened(c['sealed-file'].container, file),
    ...c.reject.map(r => `refuse ${c.key} ${r.container} ${r.error}`),
  ].join('\n') + '\n';
}

test('the C++ core reproduces the vectors and refuses what it should', { skip: !(cxx && cc) && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'steganoscope-native-')), exe = join(dir, 'test'), fromSpec = join(dir, 'spec.txt');
  const mono = join(dir, 'monocypher.o'), vendor = 'native/vendor';
  writeFileSync(fromSpec, specVectors());
  execFileSync(cc, ['-std=c99', '-O2', '-c', '-o', mono, `${vendor}/monocypher/monocypher.c`], { cwd: root });
  execFileSync(cxx, ['-std=c++17', '-O2', '-Wall', '-Wextra', '-Werror', `-I${vendor}/monocypher`, `-I${vendor}/qrcodegen`, '-o', exe,
    'native/core/steganoscope.cpp', 'native/core/containers.cpp', 'native/core/qr.cpp', 'native/core/stream.cpp', `${vendor}/qrcodegen/qrcodegen.cpp`, 'native/core/test.cpp', mono], { cwd: root });
  const r = spawnSync(exe, ['test/vectors/streams.txt', 'test/vectors/containers.txt', fromSpec], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  console.log('  ' + r.stdout.trim());
});
