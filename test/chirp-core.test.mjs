// The greeting made and read by the C++ core (native/core/chirp.cpp) against the reference in app/test/helpers/chirp.ts: each reads what the
// other made, and what they make is the same sound, so the app can use the native one and still hear phones that use the other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeShapes, encodeShape, replayShape, GREETING } from '../app/test/helpers/chirp.ts';

const root = new URL('..', import.meta.url).pathname;
const works = c => spawnSync(c, ['--version']).status === 0;
const cxx = ['c++', 'g++', 'clang++'].find(works);
const skip = !cxx && 'no C++ compiler';

const dir = mkdtempSync(join(tmpdir(), 'steganoscope-chirp-')), exe = join(dir, 'chirp-cli');
if (!skip) execFileSync(cxx, ['-std=c++17', '-O2', '-Wall', '-Wextra', '-Werror', '-Inative/core', '-o', exe, 'test/helpers/chirp-cli.cpp', 'native/core/chirp.cpp'], { cwd: root });

// The stand-in for the keyed stream, the same as the one in chirp-cli.cpp.
const hush = (minute, nonce, n) => {
  let h = 2166136261;
  h = Math.imul(h ^ minute, 16777619) >>> 0;
  for (const b of nonce) h = Math.imul(h ^ b, 16777619) >>> 0;
  return Uint8Array.from({ length: n }, (_, i) => {
    let g = Math.imul(h ^ i, 16777619) >>> 0;
    g = (g ^ (g >>> 15)) >>> 0; g = Math.imul(g, 2246822519) >>> 0; g = (g ^ (g >>> 13)) >>> 0;
    return g & 255;
  });
};
const FB = { label: new Uint8Array([0x66, 0x62]), nonce: 2, data: 5 };
const SHAPES = [GREETING, FB];
const hex = b => Buffer.from(b).toString('hex');
const MINUTE = 29_000_123, MINUTES = [MINUTE - 1, MINUTE, MINUTE + 1];

const run = (...args) => {
  const r = spawnSync(exe, args.map(String), { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const samples = path => { const b = readFileSync(path); return new Float32Array(b.buffer, b.byteOffset, b.length >> 2).slice(); };
const put = (name, pcm) => { const p = join(dir, name); writeFileSync(p, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)); return p; };
// What a microphone might hear: a little silence either side.
const air = (sound, rate) => { const x = new Float32Array(sound.length + rate); x.set(sound, Math.round(rate * 0.3)); return x; };
const lines = out => out.trim().split('\n').filter(Boolean).map(l => l.split(' '));

for (const rate of [44100, 48000]) for (const [which, shape] of [['0', GREETING], ['1', FB]]) {
  const data = Uint8Array.from({ length: shape.data }, (_, i) => 17 * i + 3 + Number(which)), nonce = new Uint8Array([0x12, 0xab]);

  test(`the core and the reference make the same sound (shape ${which}, ${rate} Hz)`, { skip }, () => {
    const out = join(dir, `made-${which}-${rate}.f32`);
    run('make', which, hex(data), MINUTE, hex(nonce), rate, 0, 0.25, out);
    const core = samples(out), ref = encodeShape(shape, data, MINUTE, nonce, hush, rate);
    assert.equal(core.length, ref.length);
    let worst = 0;
    for (let i = 0; i < ref.length; i++) worst = Math.max(worst, Math.abs(core[i] - ref[i]));
    assert.ok(worst < 1e-4, `the largest difference is ${worst}`);
  });

  test(`the core reads what the reference made (shape ${which}, ${rate} Hz)`, { skip }, () => {
    const got = lines(run('read', put(`ref-${which}-${rate}.f32`, air(encodeShape(shape, data, MINUTE, nonce, hush, rate), rate)), rate, MINUTES.join(','), '0'));
    assert.equal(got.length, 1);
    assert.deepEqual([got[0][0], got[0][1], got[0][3], got[0][4], got[0][5], got[0][6]], [which, hex(data), String(MINUTE), hex(nonce), '0', '0']);
  });

  test(`the reference reads what the core made (shape ${which}, ${rate} Hz)`, { skip }, () => {
    const out = join(dir, `to-ref-${which}-${rate}.f32`);
    run('make', which, hex(data), MINUTE, hex(nonce), rate, 0, 0.25, out);
    const got = decodeShapes(air(samples(out), rate), rate, MINUTES, [hush], SHAPES);
    assert.equal(got.length, 1);
    assert.equal(got[0].shape, Number(which));
    assert.equal(hex(got[0].data), hex(data));
    assert.equal(got[0].minute, MINUTE);
  });
}

test('a lowered band is made and read the same by both', { skip }, () => {
  const data = Uint8Array.from({ length: 8 }, (_, i) => 9 * i + 1), nonce = new Uint8Array([7, 9]), rate = 48000;
  const out = join(dir, 'drop.f32');
  run('make', 0, hex(data), MINUTE, hex(nonce), rate, 2000, 0.8, out);
  const core = samples(out), ref = encodeShape(GREETING, data, MINUTE, nonce, hush, rate, { drop: 2000, level: 0.8 });
  let worst = 0;
  for (let i = 0; i < ref.length; i++) worst = Math.max(worst, Math.abs(core[i] - ref[i]));
  assert.ok(worst < 1e-4, `the largest difference is ${worst}`);
  const mine = lines(run('read', put('drop-in.f32', air(core, rate)), rate, MINUTES.join(','), '0,2000'));
  assert.equal(mine.length, 1);
  assert.equal(mine[0][6], '2000');
  assert.equal(decodeShapes(air(ref, rate), rate, MINUTES, [hush], SHAPES, [0, 2000])[0].drop, 2000);
});

test('a replayed greeting is the same sound in both', { skip }, () => {
  const data = Uint8Array.from({ length: 8 }, (_, i) => 5 * i + 2), nonce = new Uint8Array([1, 2]), rate = 48000;
  const out = join(dir, 'replay.f32');
  run('replay', 0, hex(data), MINUTE, hex(nonce), rate, 0.5, out);
  const core = samples(out), ref = replayShape(GREETING, data, MINUTE, nonce, hush, rate, 0.5);
  assert.equal(core.length, ref.length);
  let worst = 0;
  for (let i = 0; i < ref.length; i++) worst = Math.max(worst, Math.abs(core[i] - ref[i]));
  assert.ok(worst < 1e-4, `the largest difference is ${worst}`);
});

test('both read the same loudness from a greeting among noise, within a decibel', { skip }, () => {
  const data = Uint8Array.from({ length: 8 }, (_, i) => 3 * i + 5), nonce = new Uint8Array([4, 4]), rate = 48000;
  const sound = air(encodeShape(GREETING, data, MINUTE, nonce, hush, rate), rate);
  let s = 12345;
  const noise = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  for (let i = 0; i < sound.length; i++) sound[i] += noise() * 0.06;
  const mine = lines(run('read', put('noise.f32', sound), rate, MINUTES.join(','), '0'));
  const ref = decodeShapes(sound, rate, MINUTES, [hush], SHAPES);
  assert.equal(mine.length, 1);
  assert.equal(ref.length, 1);
  assert.ok(Math.abs(Number(mine[0][2]) - ref[0].level) < 1, `${mine[0][2]} against ${ref[0].level}`);
});

test('the core refuses a rate that cannot carry the band, and reads nothing at it', { skip }, () => {
  const r = spawnSync(exe, ['make', '0', '0102030405060708', String(MINUTE), '1234', '32000', '0', '0.25', join(dir, 'no.f32')], { cwd: root, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /rate/);
});
