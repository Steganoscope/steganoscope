// A flick that goes on after the finger lifts: the speed falls away smoothly (halving about every 225 ms)
// until it is too slow to see. No React Native imports, so it is tested in Node.
export const TAU = 325;   // milliseconds in which the speed falls to a third
export const SETTLE = 0.02; // units a millisecond: slower than this, it stops

// The distance moved in `ms` milliseconds at `velocity` (units a millisecond), and the speed after that.
export function glide(velocity: number, ms: number): { move: number; velocity: number } {
  const keep = Math.exp(-ms / TAU), next = velocity * keep;
  return { move: velocity * TAU * (1 - keep), velocity: Math.abs(next) < SETTLE ? 0 : next };
}
