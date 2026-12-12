// Every local module's podspec must name a source, or `pod install` refuses it and no iOS app can be built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const modules = new URL('../app/modules/', import.meta.url);

test('every local iOS module names a source in its podspec', () => {
  let seen = 0;
  for (const name of readdirSync(modules)) {
    const ios = new URL(`${name}/ios/`, modules);
    if (!existsSync(ios)) continue;
    for (const f of readdirSync(ios).filter(f => f.endsWith('.podspec'))) {
      seen++;
      assert.match(readFileSync(new URL(f, ios), 'utf8'), /^\s*s\.source\s*=/m, `${name}/${f} has no s.source`);
    }
  }
  assert.ok(seen >= 4, `only ${seen} podspecs found`);
});
