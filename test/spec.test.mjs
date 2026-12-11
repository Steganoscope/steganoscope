import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canonical, protocolId, spec } from './helpers/spec.mjs';

const { parameters: p } = spec;
const source = name => readFileSync(new URL(`../native/core/${name}`, import.meta.url), 'utf8');
const stream = source('stream.hpp');

test('STREAM in the core is derived from the spec parameters', () => {
  assert.equal(stream.match(/STREAM = "(STG[0-9A-F]{6})"/)?.[1], protocolId(), 'spec/steganoscope.yaml parameters changed: set STREAM in native/core/stream.hpp');
});

test('the identifier covers every parameter but nothing else', () => {
  const changed = structuredClone(p);
  changed.code.limits['max-unit']++;
  assert.notEqual(protocolId(changed), protocolId());
  assert.equal(canonical({ b: 1, a: [2, 'x'] }), '{"a":[2,"x"],"b":1}');
});

test('the core has the limits of the spec', () => {
  const l = p.code.limits;
  assert.match(stream, new RegExp(`SYMBOL = ${l.symbol}, MAX_UNIT = 1u << ${Math.log2(l['max-unit'])}, MAX_SEGMENTS = ${l['max-position']};`));
  assert.match(stream, new RegExp(`MAX_B = ${l['max-block']};`));
  assert.match(source('containers.cpp'), new RegExp(`NAME = ${p.header.limits['max-name']}`));
  assert.match(source('containers.hpp'), new RegExp(`MAX_WAVE = ${p.header.limits['max-wave']}, MAX_LEVELS = ${p.header.limits['max-levels']};`));
  assert.match(stream, new RegExp(`MAX_PREVIEW_HEADER = ${p.header.limits['max-header']};`));
});

test('the units have the tags of the spec', () => {
  const [plain, sealed] = p.units.tags;
  assert.deepEqual([plain.name, sealed.name], ['plain', 'sealed']);
  const { flag } = p.units.signed;
  assert.match(source('containers.cpp'), new RegExp(`UNIT_PLAIN = ${plain.tag}, UNIT_SEALED = ${sealed.tag}, UNIT_SIGNED = 0x${flag.toString(16)};`));
  assert.equal(flag & (plain.tag | sealed.tag), 0, 'the flag is a bit no tag uses');
});

test('the core has the signature and key sizes of the spec', () => {
  const l = p.header.limits;
  assert.match(source('containers.hpp'), new RegExp(`SIGNATURE = ${p.units.signed.signature}, MAX_SENDER_KEY = ${l['max-sender']}, MAX_CERTIFICATE = ${l['max-certificate']};`));
  assert.equal(l.key, 32);
});

test('the densest notch of the broadcast slider is the most a code may hold', () => {
  const density = readFileSync(new URL('../app/src/lib/notches.ts', import.meta.url), 'utf8');
  const notches = density.match(/BLOCKS = \[([\d, ]+)\]/)?.[1].split(',').map(Number);
  assert.ok(notches && notches.length >= 2, 'BLOCKS in app/src/lib/notches.ts');
  assert.deepEqual(notches, [...notches].sort((a, b) => a - b), 'in order, thinnest first');
  assert.equal(notches.at(-1), Number(stream.match(/MAX_B = (\d+);/)?.[1]));
});
