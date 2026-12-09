// Where to look closely at a picture to see how well it was saved: the busiest square of it, since a
// blurred sky or out-of-focus ground looks the same however little of it is kept. No React Native
// imports, so it is tested in Node (test/detail.test.ts).

// The middle of the square of `side` pixels, sliding half a square at a time, in which the brightness
// changes most from pixel to pixel; as shares of the width and height. `luma` is one byte per pixel.
export function busiest(luma: Uint8Array, width: number, height: number, side: number): { x: number; y: number } {
  side = Math.max(2, Math.min(side, width, height));
  const step = Math.max(1, side >> 1);
  let best = -1, at = { x: 0.5, y: 0.5 };
  for (let top = 0; top + side <= height; top += step) {
    for (let left = 0; left + side <= width; left += step) {
      let change = 0;
      for (let y = top; y < top + side - 1; y++) {
        for (let x = left; x < left + side - 1; x++) {
          const here = luma[y * width + x];
          change += Math.abs(here - luma[y * width + x + 1]) + Math.abs(here - luma[(y + 1) * width + x]);
        }
      }
      if (change > best) { best = change; at = { x: (left + side / 2) / width, y: (top + side / 2) / height }; }
    }
  }
  return at;
}
