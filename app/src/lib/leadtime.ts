// About how long a broadcast takes to arrive, and when that is long enough to say so. The estimate is cautious:
// of every code drawn, the spare takes some, the header some, and the camera misses some, so a bit over half of the
// bytes drawn are new to the other phone. No React Native imports, so it is tested in Node (test/leadtime.test.ts).

// The share of the bytes drawn that arrive as content.
const USEFUL = 0.5;

// A broadcast longer than this is marked, so nobody starts one by accident. Nothing stops it.
export const HEAVY_SECONDS = 120;

// Seconds to send `bytes` at `speed` codes a second of `block` bytes each.
export const seconds = (bytes: number, speed: number, block: number): number => {
  if (bytes <= 0) return 0;
  const rate = speed * block * USEFUL;
  return rate > 0 ? bytes / rate : Infinity;
};

export const heavy = (bytes: number, speed: number, block: number): boolean => seconds(bytes, speed, block) > HEAVY_SECONDS;

// How long, as a few characters: whole minutes, and from two hours whole hours.
export const approx = (secs: number): string => {
  const minutes = Math.max(1, Math.round(secs / 60));
  return minutes < 120 ? `${minutes} min` : `${Math.round(secs / 3600)} h`;
};
