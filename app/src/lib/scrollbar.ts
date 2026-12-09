// The bar at the right edge of a long text: where it is, what a touch on it means, and how it follows the text.
// All in the code's own units (the code is `side` across, with `edge` of margin the text covers too). No React
// Native imports, so it is tested in Node.
import type { Point } from './quad.ts';

export type Bar = { x: number; strip: number; top: number; bottom: number; up: number; down: number };

export function bar(side: number, edge: number): Bar {
  return {
    x: side + edge - 34,        // the middle of the track
    strip: side + edge - 150,   // a touch from here to the right edge is on the bar
    top: -edge + 130, bottom: side + edge - 130, // the ends of the track
    up: -edge + 65, down: side + edge - 65,      // where the arrows at its ends are
  };
}

export type Hit = { kind: 'up' } | { kind: 'down' } | { kind: 'bar'; y: number };

// What a touch at `point` is on: an arrow at an end of the bar, the bar between them, or neither.
export function hit(point: Point, g: Bar): Hit | null {
  if (point.x < g.strip) return null;
  if (point.y < g.top) return { kind: 'up' };
  if (point.y > g.bottom) return { kind: 'down' };
  return { kind: 'bar', y: point.y };
}

const MIN_THUMB = 60;

// The part of the track the thumb covers: as much of it as the text in view (`view` long) is of the whole text
// (`maxOffset` more than `view`), and as far down as the text has been scrolled.
export function thumb(offset: number, maxOffset: number, view: number, g: Bar): { from: number; to: number } {
  const track = g.bottom - g.top;
  if (maxOffset <= 0) return { from: g.top, to: g.bottom };
  const length = Math.min(track, Math.max(MIN_THUMB, (track * view) / (maxOffset + view)));
  const from = g.top + (Math.max(0, Math.min(maxOffset, offset)) / maxOffset) * (track - length);
  return { from, to: from + length };
}

// How far down the text is scrolled when a finger at `y` holds the middle of the thumb.
export function offsetAt(y: number, maxOffset: number, view: number, g: Bar): number {
  if (maxOffset <= 0) return 0;
  const { from, to } = thumb(0, maxOffset, view, g), length = to - from, room = g.bottom - g.top - length;
  return Math.max(0, Math.min(1, (y - g.top - length / 2) / room)) * maxOffset;
}
