// A text is typed out as it arrives, but never lags more than LAG behind what has come: each new piece sets a
// deadline that far ahead, and every step shows the share of the unshown text that closes the gap by then.
// No React Native imports, so it is tested in Node (test/typing.test.ts).
export const TICK = 30; // milliseconds between steps
export const LAG = 1000; // milliseconds from an arrival to all of it being shown

// How many more characters to show, with `gap` unshown and `msLeft` to the deadline.
export const typedStep = (gap: number, msLeft: number): number => Math.min(gap, Math.max(1, Math.ceil(gap / Math.max(1, Math.ceil(msLeft / TICK)))));
