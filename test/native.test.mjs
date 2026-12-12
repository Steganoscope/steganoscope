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

const hex = s => Buffer.from(s).toString('hex').toUpperCase() || '-';

// The spec's vectors, in the line format native/core/test.cpp reads.
function specVectors() {
  const v = spec.vectors;
  return [
    `mask ${v.mask.seed} ${v.mask.n} ${v.mask.bits}`,
    ...v.base45.map(b => `base45 ${hex(b.text)} ${b.base45}`),
    ...v.systematic.map(m => `systematic ${m.seed} ${m.n} ${m.bits}`),
    `aead ${v.aead.key} ${v.aead['enc-key']} ${v.aead.nonce} ${v.aead.ad} ${v.aead.plain} ${v.aead.sealed}`,
    ...v.headers.map(h => `header ${h.packed} ${h['name-hex']} ${hex(h.mime)} ${h.segments} ${h.width} ${h.height} ${h.levels} ${h.sender} ${h.key} ${h.certificate} ${h.wave} ${h.content}`),
    ...v.units.map(u => `unit ${u['sealed-with-key'] ? v.key : '-'} ${v.transfer} ${u.position} ${u.bytes} ${u.unit}`),
    ...v['signed-units'].map(u => `signed ${u.seed} ${v.transfer} ${u.position} ${u.sealed} ${u.signed}`),
    ...v.hush.map(h => `hush ${v.key} ${h.minute} ${h.nonce || '-'} ${h.n} ${h.bytes}`),
    ...v.transfers.flatMap(t => [
      `transfer ${t.name} ${v.key} ${v.transfer} ${t.density} ${t.sent ? 1 : 0} ${hex(t.header.name)} ${hex(t.header.mime)} ${t.header.width} ${t.header.height} ${t.header.levels} ${t.header.wave} ${t.signing?.seed ?? '-'} ${t.signing?.sender ?? '-'} ${t.signing?.certificate ?? '-'}`,
      ...t.segments.map(s => `segment ${s}`),
      ...t.codes.map(c => `code ${c}`),
    ]),
  ].join('\n') + '\n';
}

test('the C++ core reproduces the vectors and refuses what it should', { skip: !(cxx && cc) && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'steganoscope-native-')), exe = join(dir, 'test'), fromSpec = join(dir, 'spec.txt');
  const mono = join(dir, 'monocypher.o'), vendor = 'native/vendor';
  writeFileSync(fromSpec, specVectors());
  execFileSync(cc, ['-std=c99', '-O2', '-c', '-o', mono, `${vendor}/monocypher/monocypher.c`], { cwd: root });
  execFileSync(cxx, ['-std=c++17', '-O2', '-Wall', '-Wextra', '-Werror', `-I${vendor}/monocypher`, `-I${vendor}/qrcodegen`, '-o', exe,
    'native/core/steganoscope.cpp', 'native/core/containers.cpp', 'native/core/qr.cpp', 'native/core/stream.cpp', 'native/core/chirp.cpp', `${vendor}/qrcodegen/qrcodegen.cpp`, 'native/core/test.cpp', mono], { cwd: root });
  const r = spawnSync(exe, ['test/vectors/primitives.txt', 'test/vectors/sealing.txt', fromSpec], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  console.log('  ' + r.stdout.trim());
});
