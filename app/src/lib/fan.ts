// Where the buttons of the menu go: on an arc above the button that opened it, spread evenly from 80° left to 80° right of straight
// up. No React Native imports, so it is tested in Node (test/fan.test.ts).
export type Point = { x: number; y: number };

export const BUTTON = 72, CLOSE = 52, REACH = 125, SPREAD = 80, MARGIN = 4;

// The centres of `n` buttons, left to right. The arc shrinks on a narrow screen so that the outer ones stay on it.
export function fan(n: number, anchor: Point, width: number, button = BUTTON): Point[] {
  const edge = Math.sin((SPREAD * Math.PI) / 180);
  const radius = Math.min(REACH, (width / 2 - button / 2 - MARGIN) / edge);
  return Array.from({ length: n }, (_, i) => {
    const angle = n === 1 ? 0 : ((-SPREAD + (2 * SPREAD * i) / (n - 1)) * Math.PI) / 180;
    return { x: anchor.x + radius * Math.sin(angle), y: anchor.y - radius * Math.cos(angle) };
  });
}
