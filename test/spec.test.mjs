import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canonical, protocolId, spec } from './helpers/spec.mjs';

const { parameters: p } = spec;
const source = name => readFileSync(new URL(`../native/core/${name}`, import.meta.url), 'utf8');
const core = source('steganoscope.hpp');

test('PROTOCOL in the core is derived from the spec parameters', () => {
  assert.equal(core.match(/PROTOCOL = "(STG[0-9A-F]{6})"/)?.[1], protocolId(), 'spec/steganoscope.yaml parameters changed: set PROTOCOL in native/core/steganoscope.hpp');
});

test('the identifier covers every parameter but nothing else', () => {
  const changed = structuredClone(p);
  changed.frame.limits['max-n']++;
  assert.notEqual(protocolId(changed), protocolId());
  assert.equal(canonical({ b: 1, a: [2, 'x'] }), '{"a":[2,"x"],"b":1}');
});

test('the core has the limits of the spec, and the containers its tags', () => {
  const { 'max-n': n, 'max-len': len, 'max-block': block } = p.frame.limits;
  assert.match(core, new RegExp(`MAX_N = ${n}, MAX_LEN = 1u << ${Math.log2(len)}, MAX_B = ${block};`));
  const [file, sealed] = p.containers.tags;
  assert.deepEqual([file.name, sealed.name], ['file', 'sealed']);
  assert.match(source('containers.hpp'), new RegExp(`TAG_FILE = ${file.tag}, TAG_SEALED = ${sealed.tag};`));
});
