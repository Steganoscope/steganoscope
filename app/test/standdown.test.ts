import { test } from 'node:test';
import assert from 'node:assert/strict';
import { standsDown } from '../src/lib/standdown.ts';

const idle = { asking: false, mime: undefined, taking: false };

test('the phone listens while the camera screen is idle or shows a picture or text', () => {
  assert.equal(standsDown(idle), false);
  assert.equal(standsDown({ ...idle, mime: 'image/webp' }), false);
  assert.equal(standsDown({ ...idle, mime: 'text/plain' }), false);
});

test('it keeps listening while sound or a clip is played, so that every kind of broadcast can be answered', () => {
  assert.equal(standsDown({ ...idle, mime: 'audio/aac' }), false);
  assert.equal(standsDown({ ...idle, mime: 'video/quicktime' }), false);
});

test('it lets go while the camera is not yet allowed', () => {
  assert.equal(standsDown({ ...idle, asking: true }), true);
});

test('it lets go while the system camera is open, which records its own sound', () => {
  assert.equal(standsDown({ ...idle, taking: true }), true);
});
