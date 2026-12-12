// Who has greeted, and where their creatures are on the screen. A phone nearby that greets (lib/air.ts, native/core/chirp.cpp) shows up as
// its creature, which walks in the free ground of the screen and sniffs when it arrives, or, with reduced motion, stands
// where it is. This holds no sound and draws nothing; it only says who is on the screen and where. The phone's own
// creature is never shown. A greeting carries the fingerprint of a phone's key (lib/fingerprint.ts), so the roster is of
// fingerprints, and a key is looked up through its own. No React Native imports, so it is tested in Node (test/greeters.test.ts).

import { FINGERPRINT_BYTES, fingerprintOf } from './fingerprint.ts';

export const CAP = 5; // creatures on the screen at once, the first to come first
export const REMEMBER = 64; // greeters kept for the crest while the app is open, the least recently heard going first
export const LEAVE_MS = 75_000; // a close phone not heard for this long leaves...
export const QUIET_LEAVE_MS = 30_000; // ...a barely heard one, for this long...
export const FADE_MS = 600; // ...fading out over this long
export const QUIET_DB = 25, CLOSE_DB = 45; // the levels of lib/air.ts that count as barely heard and as close (to be tuned on phones)
export const CYCLE_MS = 20_000; // a creature that is not close goes round: a visit to the screen, then time away
const MIN_ON = 0.4, MIN_OFF_MS = 5000; // the least share of a round a heard creature is on the screen, and the least time away
export const EXIT_MS = 2500; // the walk off the screen at the end of a visit
export const SPRITE = 40; // the side of a creature on the screen, in points

const LEG_MS = 800, MIN_STEP = 60, SNIFF_MS = 1000, STEP = 240, PACE = 70, ROUTE = 40; // a leg goes about PACE points a second (and takes at least LEG_MS), and is at least MIN_STEP long; a route is ROUTE legs and then goes round again
export const REPLAY_FAINT = 0.12, REPLAY_LOUD = 0.95; // the gain of a replayed chirp: of a phone heard barely, and of one close

export type Greeter = { id: string; print: Uint8Array; first: number; last: number; heard: number; level: number };
export type Roster = { own: string | null; greeters: Greeter[] };

const idOf = (print: Uint8Array) => Array.from(print, b => b.toString(16).padStart(2, '0')).join('');

// `own` is the phone's own key (33 bytes), or null for a phone with none.
export const emptyRoster = (own: Uint8Array | null): Roster => ({ own: own ? idOf(fingerprintOf(own)) : null, greeters: [] });

// How present a creature is, from 0 (barely heard) to 1 (close), from how loud its greeting came in.
export const presence = (level: number) => (Number.isFinite(level) ? Math.min(1, Math.max(0, (level - QUIET_DB) / (CLOSE_DB - QUIET_DB))) : 0);

// How long a phone may go unheard before its creature leaves for good: less for a quieter one.
export const leaveMs = (p: number) => QUIET_LEAVE_MS + (LEAVE_MS - QUIET_LEAVE_MS) * p;

// A greeting heard at `now` (milliseconds), at `level` decibels (see lib/air.ts; one given none is taken as close). Fingerprints
// of the wrong size, and the phone's own, are left out. A level is blended with the one before it, so that a single odd
// greeting does not change a creature's ways. A phone heard again after its creature left comes in as new.
export function hear(r: Roster, print: Uint8Array, now: number, level = CLOSE_DB): Roster {
  if (print.length !== FINGERPRINT_BYTES) return r;
  const id = idOf(print);
  if (id === r.own) return r;
  const known = r.greeters.find(g => g.id === id);
  const gone = known && now - known.last > leaveMs(presence(known.level)) + FADE_MS;
  let greeters = known
    ? r.greeters.map(g => (g === known ? (gone ? { ...g, first: now, last: now, heard: g.heard + 1, level } : { ...g, last: now, heard: g.heard + 1, level: (g.level + level) / 2 }) : g))
    : [...r.greeters, { id, print: print.slice(), first: now, last: now, heard: 1, level }];
  if (greeters.length > REMEMBER) {
    const oldest = greeters.reduce((a, b) => (b.last < a.last ? b : a));
    greeters = greeters.filter(g => g !== oldest);
  }
  return { ...r, greeters };
}

// How loud the replay of a chirp is, from 0 to 1 of the full scale, for a greeting heard at `level` decibels: faint when it came in
// barely, loud when close, in steps between.
export const replayGain = (level: number) => REPLAY_FAINT + (REPLAY_LOUD - REPLAY_FAINT) * presence(level);

// Whether a phone with this key (33 bytes, as a signed broadcast shows it) has greeted while the app has been open.
export function greeted(r: Roster, key: Uint8Array): boolean {
  try {
    const id = idOf(fingerprintOf(key));
    return r.greeters.some(g => g.id === id);
  } catch {
    return false; // not a key of the size the phones make
  }
}

// Whether a phone whose fingerprint starts with this nickname has greeted: one phone, not none and not several.
export function greetedBy(r: Roster, nickname: Uint8Array): boolean {
  if (!nickname.length) return false;
  return r.greeters.filter(g => nickname.every((b, i) => g.print[i] === b)).length === 1;
}

export type Shown = Greeter & { alpha: number; presence: number };

// The creatures to show: those heard lately, the first CAP in the order they came.
export function present(r: Roster, now: number): Shown[] {
  return r.greeters
    .map(g => ({ g, p: presence(g.level) }))
    .filter(({ g, p }) => now - g.last <= leaveMs(p) + FADE_MS)
    .map(({ g, p }) => ({ ...g, presence: p, alpha: now - g.last <= leaveMs(p) ? 1 : Math.max(0, 1 - (now - g.last - leaveMs(p)) / FADE_MS) }))
    .sort((a, b) => a.first - b.first)
    .slice(0, CAP);
}

export type Rect = { x: number; y: number; w: number; h: number };
// The screen, what creatures are to keep off (the code and what goes with it; null for nothing), the space to keep clear
// round it, and the top of the ground they may use (below the notch and the status bar).
export type Area = { width: number; height: number; avoid: Rect | null; gap: number; top: number };

// The four poses of a sniff, a quarter of a second each, from its first moment; null before and after.
export const sniffFrame = (elapsed: number): number | null => (elapsed >= 0 && elapsed < SNIFF_MS ? Math.floor((elapsed * 4) / SNIFF_MS) : null);

// The arcs a sniff shows at pose `pose` (0 to 3) for a phone of this presence (0 to 1): from one to three at most, fainter or stronger.
export function sniffArcs(pose: number, presence: number): { count: number; strength: number } {
  const p = Number.isFinite(presence) ? Math.min(1, Math.max(0, presence)) : 0;
  return { count: Math.max(0, Math.min(Math.floor(pose), 1 + Math.round(2 * p))), strength: 0.35 + 0.65 * p };
}

// A small generator that gives the same numbers for the same seed on every phone.
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seedOf(text: string, n = 0) {
  let h = 0x811c9dc5 ^ n;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

// The strips of free ground: the whole of each band above and below what is to be kept clear, which a creature never leaves.
function lanes(a: Area): { top: number; bottom: number }[] {
  const top = a.top + a.gap, bottom = a.height - a.gap;
  const bands = a.avoid
    ? [{ top, bottom: a.avoid.y - a.gap }, { top: a.avoid.y + a.avoid.h + a.gap, bottom }]
    : [{ top, bottom }];
  const out: { top: number; bottom: number }[] = [];
  for (const b of bands)
    if (b.bottom - b.top >= SPRITE) out.push({ top: b.top, bottom: b.bottom });
  return out;
}

const ease = (p: number) => p * p * (3 - 2 * p);

// Where the creature of a phone stands, `t` milliseconds after it was first heard, or null when the screen has no free
// ground for it. It walks in from a side and then wanders from place to place in one strip of free ground, never at rest and never over
// what is to be kept clear. It sniffs for a second at each chirp heard (`chirpAgo` is how long ago, in milliseconds, or null) and goes on walking. The same name gives the
// same walk, wherever and whenever.
export function walk(name: string, t: number, a: Area, remaining = Infinity, chirpAgo: number | null = null): { x: number; y: number; facing: 1 | -1; sniff: number | null } | null {
  if (remaining < EXIT_MS) {
    // The last moments of a visit: from where it was when they began, straight out by the nearer side.
    const from = walk(name, t + remaining - EXIT_MS, a);
    if (!from) return null;
    const to = from.x + SPRITE / 2 < a.width / 2 ? -SPRITE : a.width;
    return { x: from.x + (to - from.x) * ease(1 - Math.max(0, remaining) / EXIT_MS), y: from.y, facing: to >= from.x ? 1 : -1, sniff: null };
  }
  const strips = lanes(a);
  if (!strips.length) return null;
  // The strip is picked in proportion to its height, so that a thin one is not given as often as a tall one.
  const total = strips.reduce((n, b) => n + b.bottom - b.top, 0);
  let pick = random(seedOf(name))() * total, strip = strips[strips.length - 1];
  for (const b of strips) { if (pick < b.bottom - b.top) { strip = b; break; } pick -= b.bottom - b.top; }
  const left = a.gap, right = a.width - a.gap - SPRITE, top = strip.top, bottom = Math.max(strip.top, strip.bottom - SPRITE);
  // A route of ROUTE stops: each a step of random length and direction from the last, bounced back off the edges of the free ground, so that the
  // creature turns about all the time and goes up and down as much as across. The last leg comes back to the first stop, and the route goes round again.
  const bounce = (v: number, lo: number, hi: number) => {
    const w = hi - lo;
    if (w <= 0) return lo;
    let m = (v - lo) % (2 * w);
    if (m < 0) m += 2 * w;
    return lo + (m > w ? 2 * w - m : m);
  };
  const r = random(seedOf(name, 1));
  const stops: { x: number; y: number }[] = [{ x: left + r() * (right - left), y: top + r() * (bottom - top) }];
  for (let i = 1; i < ROUTE; i++) {
    const last = stops[i - 1], angle = r() * 2 * Math.PI, length = STEP * (0.4 + 0.6 * r());
    let next = last;
    // a step that the edges bounce back to almost where it began is turned a quarter round until it goes somewhere
    for (let k = 0; k < 4 && Math.hypot(next.x - last.x, next.y - last.y) < MIN_STEP; k++) {
      next = { x: bounce(last.x + Math.cos(angle + (k * Math.PI) / 2) * length, left, right), y: bounce(last.y + Math.sin(angle + (k * Math.PI) / 2) * length, top, bottom) };
    }
    stops.push(next);
  }
  const fromLeft = random(seedOf(name, 0))() < 0.5;
  const start = { x: fromLeft ? -SPRITE : a.width, y: stops[0].y };
  const takes = (from: { x: number; y: number }, to: { x: number; y: number }) => Math.max(LEG_MS, (Math.hypot(to.x - from.x, to.y - from.y) / PACE) * 1000);
  let from = start, to = stops[0], ms = takes(from, to), into = t;
  if (t >= ms) {
    // past the walk in: along the route, which goes round again
    let legs = stops.map((s, i) => takes(s, stops[(i + 1) % ROUTE])), round = legs.reduce((n, v) => n + v, 0);
    into = (t - ms) % round;
    let i = 0;
    while (into >= legs[i]) { into -= legs[i]; i++; }
    from = stops[i]; to = stops[(i + 1) % ROUTE]; ms = legs[i];
  }
  const u = Math.min(1, Math.max(0, into / ms)), p = 0.35 * u + 0.65 * ease(u); // never at rest: it only slows to a third of its pace at each point
  return {
    x: from.x + (to.x - from.x) * p,
    y: from.y + (to.y - from.y) * p,
    facing: to.x >= from.x ? 1 : -1,
    sniff: chirpAgo === null ? null : sniffFrame(chirpAgo),
  };
}

// Where a creature stands when it does not walk (reduced motion): the first place it would have walked to, or null when
// there is no free ground.
export function stand(name: string, a: Area): { x: number; y: number } | null {
  const strips = lanes(a);
  if (!strips.length) return null;
  const strip = strips[seedOf(name) % strips.length], r = random(seedOf(name, 1));
  const left = a.gap, right = a.width - a.gap - SPRITE;
  return { x: left + r() * Math.max(0, right - left), y: strip.top + r() * Math.max(0, strip.bottom - SPRITE - strip.top) };
}

// The visit a creature of this presence is on at `since` milliseconds after it came: `k` counts the visits, `into` is how
// long this one has lasted and `left` how much remains (for ever for a close creature, which stays). Null when it is away.
// A creature that is not close is on the screen for part of each round, more of it the louder it was heard, and away for
// the rest of it.
export function visit(p: number, since: number): { k: number; into: number; left: number } | null {
  const share = MIN_ON + (1 - MIN_ON) * p;
  if (CYCLE_MS * (1 - share) < MIN_OFF_MS) return { k: 0, into: since, left: Infinity };
  const k = Math.floor(since / CYCLE_MS), into = since - k * CYCLE_MS, on = CYCLE_MS * share;
  return into < on ? { k, into, left: on - into } : null;
}

// Where the creature of a phone stands `since` milliseconds after it came, or null while it is away or there is no room.
// Every visit begins with a walk in from a side and a sniff, and ends with a walk out; each takes its own way.
export function appear(name: string, since: number, p: number, a: Area, chirpAgo: number | null = null) {
  const v = visit(p, since);
  return v ? walk(`${name}:${v.k}`, v.into, a, v.left, chirpAgo) : null;
}

// The same with reduced motion: it stands in one place for the length of a visit.
export function standing(name: string, since: number, p: number, a: Area) {
  return visit(p, since) ? stand(name, a) : null;
}
