import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraAction } from '../src/lib/permission.ts';

test('a camera not yet asked for is asked for', () => {
  assert.equal(cameraAction({ granted: false, canAskAgain: true }), 'ask');
});

test('a camera that was refused for good can only be allowed in Settings', () => {
  assert.equal(cameraAction({ granted: false, canAskAgain: false }), 'settings');
});

test('a camera that is allowed needs nothing', () => {
  assert.equal(cameraAction({ granted: true, canAskAgain: true }), 'none');
  assert.equal(cameraAction({ granted: true, canAskAgain: false }), 'none');
});

test('before the answer is known, nothing is offered', () => {
  assert.equal(cameraAction(null), 'none');
});
