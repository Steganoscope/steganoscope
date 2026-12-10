// Where a code is in the camera's view, and the transform that lays a square onto it. No React Native
// imports, so it is tested in Node (test/quad.test.ts).
export type Point = { x: number; y: number };
export type Quad = [Point, Point, Point, Point]; // clockwise from the code's own top left corner

// The camera's four corners as a Quad. Both platforms begin at the code's top left, but Android goes
// round clockwise and iOS the other way. Returns null for anything else.
export function toQuad(points: Point[] | undefined): Quad | null {
  if (!points || points.length !== 4 || points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
  const [a, b, c, d] = points;
  let area = 0; // positive when clockwise on a screen, where y grows downwards
  points.forEach((p, i) => { const q = points[(i + 1) % 4]; area += p.x * q.y - q.x * p.y; });
  if (Math.abs(area) < 100) return null;
  return area > 0 ? [a, b, c, d] : [a, d, c, b];
}

// The 3×3 matrix, row by row, that takes the square (0,0)–(side,side) onto the quad, in perspective.
export function homography(side: number, [p0, p1, p2, p3]: Quad): number[] {
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = det ? (dx3 * dy2 - dx2 * dy3) / det : 0, h = det ? (dx1 * dy3 - dx3 * dy1) / det : 0;
  return [
    (p1.x - p0.x + g * p1.x) / side, (p3.x - p0.x + h * p3.x) / side, p0.x,
    (p1.y - p0.y + g * p1.y) / side, (p3.y - p0.y + h * p3.y) / side, p0.y,
    g / side, h / side, 1,
  ];
}

// Part of the way from one quad to another: the camera reports positions in steps.
export const between = (from: Quad, to: Quad, share: number) =>
  from.map((p, i) => ({ x: p.x + (to[i].x - p.x) * share, y: p.y + (to[i].y - p.y) * share })) as Quad;

// Where a point of the screen is on the code: the other way from `homography`, in the square (0,0)–(side,side).
// Null when the quad is flat on its edge.
export function locate(quad: Quad, p: Point, side: number): Point | null {
  const [a, b, c, d, e, f, g, h, i] = homography(side, quad);
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!det) return null;
  const x = (e * i - f * h) * p.x + (c * h - b * i) * p.y + (b * f - c * e);
  const y = (f * g - d * i) * p.x + (a * i - c * g) * p.y + (c * d - a * f);
  const w = (d * h - e * g) * p.x + (b * g - a * h) * p.y + (a * e - b * d);
  return w ? { x: x / w, y: y / w } : null;
}
