// Every screen that has a back button must also be left by swiping from the edge, and be a normal step in the stack (a full-screen
// modal cannot be swiped away on iOS). Read from the source, so that adding a screen without them fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const SCREENS = ['message', 'record', 'choose', 'broadcast'];

for (const name of SCREENS) {
  test(`${name} has a back button`, () => {
    const source = read(`app/${name}.tsx`);
    assert.match(source, /import \{ Back \} from '..\/components\/Back\.tsx'/);
    assert.match(source, /<Back[ />]/);
  });

  test(`${name} is left by the swipe from the edge too, as a step in the stack`, () => {
    const line = read('app/_layout.tsx').split('\n').find(l => l.includes(`<Stack.Screen name="${name}"`));
    assert.ok(line, `${name} is in the layout`);
    assert.match(line!, /gestureEnabled: true/);
    assert.doesNotMatch(line!, /presentation/);
  });

  // From iOS 26 the stack lets a drag from anywhere on the screen go back unless it is told not to: a finger on a slider, or a hand
  // moving across the screen, then starts to leave it. Only the swipe from the edge goes back.
  test(`${name} is left by a swipe from the edge only, never by one from the middle of the screen`, () => {
    const line = read('app/_layout.tsx').split('\n').find(l => l.includes(`<Stack.Screen name="${name}"`));
    assert.match(line!, /fullScreenGestureEnabled: false/);
  });
}

test('every screen with a back button is listed above', () => {
  const found = readdirSync(new URL('../src/app/', import.meta.url)).filter(f => f.endsWith('.tsx') && /components\/Back\.tsx/.test(read(`app/${f}`))).map(f => f.replace('.tsx', ''));
  assert.deepEqual(found.sort(), [...SCREENS].sort());
});
