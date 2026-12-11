// The release pipeline's own rules, checked on the files: what runs there is pinned, what holds secrets is narrow,
// and what the protocol and the pipeline are is reviewed by the people named for them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const dir = new URL('../.github/workflows/', import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith('.yml'));
const read = f => readFileSync(new URL(f, dir), 'utf8');

test('every action is pinned to a full commit, with its version in a comment', () => {
  for (const f of files) {
    for (const line of read(f).split('\n')) {
      const m = /^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/.exec(line);
      if (!m || m[1].startsWith('./')) continue;
      assert.match(m[1], /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${f}: ${m[1]} is not pinned to a commit`);
      assert.match(m[2], /#\s*v\d/, `${f}: ${m[1]} has no version comment`);
    }
  }
});

test('nothing is fetched at its latest version, and nothing runs on a fork\'s own terms', () => {
  for (const f of files) {
    const text = read(f);
    assert.doesNotMatch(text, /@latest\b/, `${f}: a tool is fetched at "latest"`);
    assert.doesNotMatch(text, /pull_request_target/, `${f}: pull_request_target gives a fork's code the repository's secrets`);
  }
});

test('every workflow says what its token may do, and secrets stay out of what a pull request runs', () => {
  for (const f of files) {
    const text = read(f);
    assert.match(text, /^permissions:/m, `${f}: no top-level permissions`);
    const secrets = text.match(/secrets\.(?!GITHUB_TOKEN)\w+/g) ?? [];
    if (!secrets.length) continue;
    assert.doesNotMatch(text, /^\s*pull_request:?/m, `${f}: uses secrets and runs on pull requests`);
    assert.match(text, /^\s*environment:/m, `${f}: uses secrets outside an environment`);
  }
  assert.match(read('release.yml'), /environment:\s*signing/);
});

test('a release attests its build and lists what is in it', () => {
  const text = read('release.yml');
  assert.match(text, /attest-build-provenance@[0-9a-f]{40}/);
  assert.match(text, /attest-sbom@[0-9a-f]{40}/);
  assert.match(text, /id-token:\s*write/);
  assert.match(text, /attestations:\s*write/);
  assert.match(text, /npm sbom/);
});

test('the protocol, the pipeline and the owners file have named reviewers', () => {
  assert.ok(existsSync(new URL('../.github/CODEOWNERS', import.meta.url)), 'no CODEOWNERS');
  const owners = readFileSync(new URL('../.github/CODEOWNERS', import.meta.url), 'utf8');
  for (const path of ['/native/core/', '/.github/', '/spec/', '/docs/security.md', '/.github/CODEOWNERS']) {
    assert.match(owners, new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\s+@\\S+`, 'm'), `${path} has no owner`);
  }
});
