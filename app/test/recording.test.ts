import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buttons, step, holdsFile } from '../src/lib/recording.ts';

test('one press starts, the next stops: the take is then kept to be heard, redone or broadcast', () => {
  assert.equal(step('idle', 'record'), 'recording');
  assert.equal(step('recording', 'stop'), 'recorded');
  assert.equal(step('recorded', 'again'), 'idle');
});

test('events that do not belong to a stage change nothing', () => {
  assert.equal(step('idle', 'stop'), 'idle');
  assert.equal(step('idle', 'again'), 'idle');
  assert.equal(step('recording', 'record'), 'recording');
  assert.equal(step('recording', 'again'), 'recording', 'a take in progress is not thrown away by accident');
  assert.equal(step('recorded', 'record'), 'recorded');
  assert.equal(step('recorded', 'stop'), 'recorded');
});

test('each stage offers its buttons, in order', () => {
  assert.deepEqual(buttons('idle'), ['record']);
  assert.deepEqual(buttons('recording'), ['stop']);
  assert.deepEqual(buttons('recorded'), ['again', 'send', 'play']);
});

test('a file is held while recording and after, until it is sent or thrown away', () => {
  assert.equal(holdsFile('idle'), false);
  assert.equal(holdsFile('recording'), true);
  assert.equal(holdsFile('recorded'), true);
});
