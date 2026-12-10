// Pinching the camera view to zoom. No React Native imports, so it is tested in Node (test/zoom.test.ts).

// The camera's zoom is a setting from 0 to 1 of the phone's range; on an iPhone it grows steeply, as the
// maximum factor to the power of the setting. This stops at about 3x on a phone whose range is 16x, which
// is an estimate: the app cannot read the range. Past about 3x the picture is only enlarged, not sharper.
export const MAX_ZOOM = 0.35;
// How far the fingers travel, in points, to go through the whole range.
export const SPAN = 260;

export type Touch = { pageX: number; pageY: number };

// The distance between the first two fingers, or null unless there are two.
export const gap = (touches: readonly Touch[]) =>
  touches.length === 2 ? Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY) : null;

// The setting after the fingers have moved from `startGap` apart to `now` apart, from where it began.
export const zoomed = (begun: number, startGap: number, now: number) => Math.min(MAX_ZOOM, Math.max(0, begun + (MAX_ZOOM * (now - startGap)) / SPAN));
