import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { builtApps } from '../scripts/built-apps.mjs';

// A DerivedData folder with one app binary per entry, each made at the given time (in seconds).
function derived(apps: Record<string, number>) {
  const root = mkdtempSync(join(tmpdir(), 'derived-'));
  for (const [path, made] of Object.entries(apps)) {
    const dir = join(root, path);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'Steganoscope'), 'binary');
    utimesSync(join(dir, 'Steganoscope'), made, made);
  }
  return root;
}
const PHONE = 'Steganoscope-abc/Build/Products/Release-iphoneos/Steganoscope.app';
const SIMULATOR = 'Steganoscope-abc/Build/Products/Release-iphonesimulator/Steganoscope.app';

test('an app built for a phone is found', () => {
  const root = derived({ [PHONE]: 2000 });
  assert.deepEqual(builtApps(root, 1_000_000), [join(root, PHONE)]);
});

test('an app built for the Simulator is found', () => {
  const root = derived({ [SIMULATOR]: 2000 });
  assert.deepEqual(builtApps(root, 1_000_000), [join(root, SIMULATOR)]);
});

test('an app made before the build began is not the one just built', () => {
  const root = derived({ [PHONE]: 1000, [SIMULATOR]: 1000 });
  assert.deepEqual(builtApps(root, 1_500_000), []);
});

test('only Steganoscope builds are looked at', () => {
  const root = derived({ 'Other-abc/Build/Products/Release-iphonesimulator/Steganoscope.app': 2000 });
  assert.deepEqual(builtApps(root, 1_000_000), []);
});

test('both a phone build and a Simulator build of the same run are found', () => {
  const root = derived({ [PHONE]: 2000, [SIMULATOR]: 2000 });
  assert.deepEqual(builtApps(root, 1_000_000).sort(), [join(root, PHONE), join(root, SIMULATOR)].sort());
});
