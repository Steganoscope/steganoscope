import { test } from 'node:test';
import assert from 'node:assert/strict';
import { after, backedTo, isBack, leftBy } from '../src/lib/route.ts';

test('a send from a screen goes on over it; one from outside the app starts fresh', () => {
  assert.deepEqual(after({ choosing: false, fresh: false }), { dismiss: false, to: '/broadcast' });
  assert.deepEqual(after({ choosing: true, fresh: false }), { dismiss: false, to: '/choose' });
  assert.deepEqual(after({ choosing: false, fresh: true }), { dismiss: true, to: '/broadcast' });
  assert.deepEqual(after({ choosing: true, fresh: true }), { dismiss: true, to: '/choose' });
});

test('a screen is left by going back with the button, the system button or the swipe, and by nothing else', () => {
  assert.equal(isBack('GO_BACK'), true, 'the button and the system back');
  assert.equal(isBack('POP'), true, 'the swipe');
  for (const type of ['POP_TO_TOP', 'REPLACE', 'RESET', 'NAVIGATE', 'PUSH']) assert.equal(isBack(type), false, type);
});

test('the menu opens again only when going back lands on the start screen', () => {
  assert.equal(backedTo('index'), true);
  assert.equal(backedTo('choose'), false);
  assert.equal(backedTo('message'), false);
  assert.equal(backedTo(undefined), false);
});

test('the log says how a screen was left: by the back button, by the swipe or the system back, or by something else', () => {
  assert.equal(leftBy('GO_BACK'), 'back button');
  assert.equal(leftBy('POP'), 'swipe or system back');
  assert.equal(leftBy('REPLACE'), 'replaced');
  assert.equal(leftBy('POP_TO_TOP'), 'POP_TO_TOP'); // anything else is named as it is
});
