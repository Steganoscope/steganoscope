import { test } from 'node:test';
import assert from 'node:assert/strict';
import { after, backedTo, isBack } from '../src/lib/route.ts';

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
