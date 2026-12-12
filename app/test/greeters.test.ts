import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprintOf } from '../src/lib/fingerprint.ts';
import { CAP, CLOSE_DB, CYCLE_MS, EXIT_MS, FADE_MS, LEAVE_MS, QUIET_DB, QUIET_LEAVE_MS, REMEMBER, REPLAY_FAINT, REPLAY_LOUD, SPRITE, appear, emptyRoster, greeted, hear, leaveMs, presence, present, replayGain, sniffArcs, sniffFrame, stand, standing, visit, walk, type Area, type Rect } from '../src/lib/greeters.ts';

const key = (n: number) => Uint8Array.from({ length: 33 }, (_, i) => (n * 13 + i * 5 + (i === 0 ? 2 : 0)) & 255);
const OWN = key(1000);
// What a greeting carries is the fingerprint of the key; the key itself is what a signed broadcast shows.
const id = (n: number) => fingerprintOf(key(n));

test('hearing a phone adds its creature once, however often it greets', () => {
  let r = emptyRoster(OWN);
  r = hear(r, id(1), 1000);
  r = hear(r, id(1), 21_000);
  r = hear(r, id(2), 22_000);
  const shown = present(r, 23_000);
  assert.equal(shown.length, 2);
  assert.deepEqual([...shown[0].print], [...id(1)]);
  assert.equal(shown[0].first, 1000);
  assert.equal(shown[0].last, 21_000);
  assert.equal(shown[0].heard, 2);
});

test('the phone itself is never in its own row, however it hears itself', () => {
  let r = emptyRoster(OWN);
  r = hear(r, fingerprintOf(OWN), 1000);
  assert.equal(present(r, 2000).length, 0);
  assert.equal(greeted(r, OWN), false);
});

test('anything that is not a fingerprint of the size greetings carry is not a greeter', () => {
  let r = emptyRoster(OWN);
  for (const n of [0, 1, 7, 9, 33]) r = hear(r, new Uint8Array(n).fill(7), 1000);
  assert.equal(present(r, 2000).length, 0);
});

test('at most five creatures are on the screen, the first to come first', () => {
  let r = emptyRoster(OWN);
  for (let i = 1; i <= 7; i++) r = hear(r, id(i), i * 1000);
  const shown = present(r, 8000);
  assert.equal(CAP, 5);
  assert.equal(shown.length, CAP);
  assert.deepEqual(shown.map(g => g.first), [1000, 2000, 3000, 4000, 5000]);
});

test('a phone that has not been heard for a while leaves the row, and fades out first', () => {
  let r = emptyRoster(OWN);
  r = hear(r, id(1), 0);
  r = hear(r, id(2), 50_000);
  assert.equal(present(r, LEAVE_MS - 1).length, 2);
  assert.equal(present(r, LEAVE_MS + 1).length, 2, 'fading out');
  assert.ok(present(r, LEAVE_MS + FADE_MS / 2)[0].alpha > 0 && present(r, LEAVE_MS + FADE_MS / 2)[0].alpha < 1);
  assert.equal(present(r, LEAVE_MS - 1)[0].alpha, 1);
  assert.equal(present(r, LEAVE_MS + FADE_MS + 1).length, 1);
  assert.deepEqual([...present(r, LEAVE_MS + FADE_MS + 1)[0].print], [...id(2)]);
});

test('a phone that greeted is remembered for the crest while the app is open, even after it has left the row', () => {
  let r = emptyRoster(OWN);
  r = hear(r, id(1), 0);
  assert.equal(greeted(r, key(1)), true);
  assert.equal(greeted(r, key(2)), false);
  assert.equal(present(r, 10 * LEAVE_MS).length, 0);
  assert.equal(greeted(r, key(1)), true);
  assert.equal(greeted(r, new Uint8Array(33)), false);
  assert.equal(greeted(r, new Uint8Array(5)), false);
});

test('a few greeters are remembered, not every phone ever heard: the oldest go first', () => {
  let r = emptyRoster(OWN);
  for (let i = 1; i <= REMEMBER + 20; i++) r = hear(r, id(i), i);
  assert.equal(greeted(r, key(1)), false);
  assert.equal(greeted(r, key(20)), false);
  assert.equal(greeted(r, key(21)), true);
  assert.equal(greeted(r, key(REMEMBER + 20)), true);
  r = hear(r, id(21), 999_999); // heard again: now the newest
  r = hear(r, id(REMEMBER + 100), 1_000_000);
  assert.equal(greeted(r, key(21)), true);
  assert.equal(greeted(r, key(22)), false);
});

test('a roster without its own key still lists the others', () => {
  let r = emptyRoster(null);
  r = hear(r, id(1), 1);
  assert.equal(present(r, 2).length, 1);
});

// A phone-sized screen, with the code, its sliders and caption in the middle that creatures are to keep off.
const AREA: Area = { width: 390, height: 780, avoid: { x: 45, y: 220, w: 300, h: 300 }, gap: 8, top: 60 };
const hits = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const sprite = (p: { x: number; y: number }): Rect => ({ x: p.x, y: p.y, w: SPRITE, h: SPRITE });

test('a creature walks in the free ground above or below what is to be kept clear, and not over it', () => {
  for (let s = 0; s < 40; s++) {
    const id = `greeter ${s}`;
    for (let t = 0; t <= 180_000; t += 250) {
      const p = walk(id, t, AREA)!;
      assert.ok(p, 'there is room');
      const r = sprite(p);
      assert.ok(!hits(r, AREA.avoid!), `${id} at ${t} over the code`);
      if (t > 6000) assert.ok(r.x >= 0 && r.y >= AREA.top && r.x + r.w <= AREA.width && r.y + r.h <= AREA.height, `${id} at ${t} off the ground`);
    }
  }
});

test('with nothing to keep clear a creature walks over the whole screen, below the top inset', () => {
  const free: Area = { ...AREA, avoid: null };
  let low = 1e9, high = 0, over = false;
  for (let s = 0; s < 40; s++) for (let t = 6000; t < 120_000; t += 500) {
    const p = walk(`f${s}`, t, free)!;
    low = Math.min(low, p.y); high = Math.max(high, p.y);
    over ||= hits(sprite(p), AREA.avoid!);
  }
  assert.ok(low < 150 && high > 600, `${low} to ${high}`);
  assert.ok(over, 'it does cross the middle');
  assert.ok(low >= AREA.top);
});

test('a creature wanders up and down as much as across, over most of the free height, and not only from side to side', () => {
  const free: Area = { width: 390, height: 760, avoid: null, gap: 12, top: 60 };
  const height = free.height - free.gap - (free.top + free.gap) - SPRITE;
  let across = 0, along = 0, least = Infinity;
  for (let s = 0; s < 30; s++) {
    let last = walk(`w${s}`, 6000, free)!, low = Infinity, high = -Infinity;
    for (let t = 6050; t <= 120_000; t += 50) {
      const p = walk(`w${s}`, t, free)!;
      across += Math.abs(p.x - last.x); along += Math.abs(p.y - last.y);
      low = Math.min(low, p.y); high = Math.max(high, p.y);
      last = p;
    }
    least = Math.min(least, high - low);
  }
  assert.ok(along / across >= 0.6, `up and down ${(along / across).toFixed(2)} of across`);
  assert.ok(least >= 0.5 * height, `the least any creature covered of the height: ${least.toFixed(0)} of ${height}`);
});

test('with no room nothing walks and nothing stands', () => {
  const crammed: Area = { width: 390, height: 300, avoid: { x: 20, y: 70, w: 350, h: 220 }, gap: 8, top: 60 };
  assert.equal(walk('x', 5000, crammed), null);
  assert.equal(stand('x', crammed), null);
});

test('a creature that comes in begins off the screen, at a side', () => {
  for (let s = 0; s < 20; s++) {
    const p = walk(`greeter ${s}`, 0, AREA)!;
    assert.ok(p.x <= -SPRITE + 1 || p.x >= AREA.width - 1, `x ${p.x}`);
  }
});

test('it walks at a pace the eye follows, and the same creature walks the same way every time', () => {
  for (let s = 0; s < 20; s++) {
    let last = walk(`g${s}`, 0, AREA)!, top = 0;
    for (let t = 50; t <= 60_000; t += 50) {
      const p = walk(`g${s}`, t, AREA)!;
      top = Math.max(top, Math.hypot(p.x - last.x, p.y - last.y) / 0.05);
      last = p;
    }
    assert.ok(top <= 200, `g${s}: ${top} points a second`);
    assert.deepEqual(walk(`g${s}`, 12_345, AREA), walk(`g${s}`, 12_345, AREA));
  }
  assert.notDeepEqual(walk('a', 20_000, AREA), walk('b', 20_000, AREA));
});

test('it sniffs for a second at every chirp, wherever it is, in four poses, and not otherwise', () => {
  for (const t of [3000, 20_000, 61_234]) {
    const poses = new Set<number>();
    for (let ago = 0; ago < 1000; ago += 20) { const s = walk('sniffer', t, AREA, Infinity, ago)!.sniff; if (s !== null) poses.add(s); }
    assert.deepEqual([...poses].sort(), [0, 1, 2, 3], `at ${t}`);
    assert.equal(walk('sniffer', t, AREA, Infinity, 1100)!.sniff, null);
    assert.equal(walk('sniffer', t, AREA)!.sniff, null, 'no chirp, no sniff');
    assert.equal(walk('sniffer', t, AREA, Infinity, null)!.sniff, null);
  }
  assert.equal(sniffFrame(-1), null);
  assert.equal(sniffFrame(0), 0);
  assert.equal(sniffFrame(999), 3);
  assert.equal(sniffFrame(1000), null);
});

// The length of the way a creature walks between two moments, in 50 ms steps.
const travelled = (id: string, from: number, to: number, ago: number | null = null) => {
  let sum = 0, last = walk(id, from, AREA, Infinity, ago)!;
  for (let t = from + 50; t <= to; t += 50) { const p = walk(id, t, AREA, Infinity, ago === null ? null : ago + (t - from))!; sum += Math.hypot(p.x - last.x, p.y - last.y); last = p; }
  return sum;
};

test('a creature never sits: it keeps moving the whole time it is on the screen, sniffing or not', () => {
  for (let s = 0; s < 30; s++) {
    const id = `walker ${s}`;
    for (let t = 6000; t < 120_000; t += 250) assert.ok(travelled(id, t, t + 500) >= 2, `${id} walked only ${travelled(id, t, t + 500)} points in half a second at ${t}`);
  }
  // sniffing does not stop it
  assert.ok(travelled('sniffer', 30_000, 30_900, 0) >= 3);
  assert.ok(walk('sniffer', 30_000, AREA, Infinity, 0)!.sniff !== null && walk('sniffer', 30_500, AREA, Infinity, 500)!.sniff !== null);
});

test('how far a sniff reaches follows how loud the phone was: a loud one makes more and stronger arcs than a faint one', () => {
  const quiet = sniffArcs(3, 0), loud = sniffArcs(3, 1), middle = sniffArcs(3, 0.5);
  assert.equal(quiet.count, 1);
  assert.equal(loud.count, 3);
  assert.ok(middle.count >= quiet.count && middle.count <= loud.count);
  assert.ok(quiet.strength < middle.strength && middle.strength < loud.strength);
  assert.ok(quiet.strength > 0.2 && loud.strength <= 1);
  assert.equal(sniffArcs(0, 1).count, 0, 'the first pose has none yet');
  assert.ok(sniffArcs(1, 1).count <= 1 && sniffArcs(2, 1).count <= 2);
  assert.deepEqual(sniffArcs(3, Number.NaN), sniffArcs(3, 0));
});

test('the sound of a replayed chirp follows how loud the phone was heard: close is loud, far is faint, in between in steps', () => {
  assert.equal(REPLAY_FAINT, 0.12);
  assert.equal(REPLAY_LOUD, 0.95);
  assert.equal(replayGain(CLOSE_DB), REPLAY_LOUD);
  assert.equal(replayGain(QUIET_DB), REPLAY_FAINT);
  assert.equal(replayGain(CLOSE_DB + 15), REPLAY_LOUD);
  assert.equal(replayGain(0), REPLAY_FAINT);
  assert.equal(replayGain(Number.NaN), REPLAY_FAINT);
  let last = -1;
  for (let l = QUIET_DB; l <= CLOSE_DB; l += 1) { const g = replayGain(l); assert.ok(g >= last, `${l}`); last = g; }
  const mid = replayGain((QUIET_DB + CLOSE_DB) / 2);
  assert.ok(mid > 0.4 && mid < 0.6, `${mid}`);
});

test('with reduced motion a creature stands still in free ground, the same place every time, and has no sniff', () => {
  const spots = new Set<string>();
  for (let s = 0; s < 40; s++) {
    const p = stand(`s${s}`, AREA)!;
    assert.ok(p);
    const r = sprite(p);
    assert.ok(!hits(r, AREA.avoid!) && r.x >= 0 && r.x + r.w <= AREA.width && r.y >= AREA.top && r.y + r.h <= AREA.height, `s${s}`);
    assert.deepEqual(stand(`s${s}`, AREA), p);
    spots.add(`${p.x.toFixed(0)},${p.y.toFixed(0)}`);
  }
  assert.ok(spots.size >= 30, 'not all in one place');
});

// How present a creature is follows how loud its greeting came in.
test('presence runs from 0 for a barely heard greeting to 1 for a close one, and never outside', () => {
  assert.equal(presence(CLOSE_DB), 1);
  assert.equal(presence(CLOSE_DB + 15), 1);
  assert.equal(presence(QUIET_DB), 0);
  assert.equal(presence(-30), 0);
  assert.equal(presence(NaN), 0);
  let last = -1;
  for (let l = QUIET_DB - 2; l <= CLOSE_DB + 2; l += 0.5) { const p = presence(l); assert.ok(p >= last && p >= 0 && p <= 1); last = p; }
  assert.ok(presence((QUIET_DB + CLOSE_DB) / 2) > 0.3 && presence((QUIET_DB + CLOSE_DB) / 2) < 0.7);
});

test('a greeter keeps how loud it came in, blended with the last, so one odd greeting does not swing it', () => {
  let r = emptyRoster(OWN);
  r = hear(r, id(1), 0, 30);
  assert.equal(present(r, 1)[0].level, 30);
  r = hear(r, id(1), 20_000, 10);
  const l = present(r, 20_001)[0].level;
  assert.ok(l < 30 && l > 10, `${l}`);
  for (let i = 1; i <= 8; i++) r = hear(r, id(1), 20_000 + i * 20_000, 10);
  assert.ok(present(r, 20_000 + 8 * 20_000 + 1)[0].level < 11, 'settles to the new level');
});

test('a greeting heard without a level counts as a close one', () => {
  const r = hear(emptyRoster(OWN), id(1), 0);
  assert.equal(presence(present(r, 1)[0].level), 1);
});

test('a quiet creature leaves for good sooner than a loud one, in steps between', () => {
  assert.equal(leaveMs(1), LEAVE_MS);
  assert.equal(leaveMs(0), QUIET_LEAVE_MS);
  assert.equal(QUIET_LEAVE_MS, 30_000);
  assert.ok(leaveMs(0.5) > QUIET_LEAVE_MS && leaveMs(0.5) < LEAVE_MS);
  let r = emptyRoster(OWN);
  r = hear(r, id(1), 0, QUIET_DB);
  r = hear(r, id(2), 0, CLOSE_DB);
  assert.equal(present(r, QUIET_LEAVE_MS - 1).length, 2);
  assert.equal(present(r, QUIET_LEAVE_MS + FADE_MS / 2).length, 2, 'fading out');
  assert.ok(present(r, QUIET_LEAVE_MS + FADE_MS / 2).find(g => g.id === Buffer.from(id(1)).toString('hex'))!.alpha < 1);
  const later = present(r, QUIET_LEAVE_MS + FADE_MS + 1);
  assert.equal(later.length, 1);
  assert.deepEqual([...later[0].print], [...id(2)]);
  assert.equal(present(r, LEAVE_MS - 1).length, 1);
  assert.equal(present(r, LEAVE_MS + FADE_MS + 1).length, 0);
});

test('a phone heard again after it left comes in as new, at the time it is heard', () => {
  let r = emptyRoster(OWN);
  r = hear(r, id(1), 0, QUIET_DB);
  r = hear(r, id(1), 100_000, CLOSE_DB);
  const g = present(r, 100_001)[0];
  assert.equal(g.first, 100_000);
  assert.equal(g.level, CLOSE_DB, 'its old level is forgotten');
  assert.equal(g.heard, 2);
  assert.equal(greeted(r, key(1)), true);
});

test('a close creature never leaves the screen while it is heard; a quieter one is there for less of each round', () => {
  const on = (p: number) => { let n = 0; for (let t = 0; t < CYCLE_MS * 6; t += 100) if (visit(p, t)) n++; return n / (CYCLE_MS * 6 / 100); };
  assert.equal(on(1), 1);
  assert.deepEqual(visit(1, 5 * CYCLE_MS + 7), { k: 0, into: 5 * CYCLE_MS + 7, left: Infinity });
  const shares = [0, 0.2, 0.4, 0.55].map(on);
  for (let i = 1; i < shares.length; i++) assert.ok(shares[i] > shares[i - 1], shares.join(' '));
  assert.ok(shares[0] >= 0.35 && shares[0] <= 0.45, `barely heard: ${shares[0]}`);
  assert.ok(shares[3] < 1, 'still goes out now and then');
});

test('a quiet creature is out of sight for a while between visits, and a visit is long enough to walk in and out', () => {
  for (const p of [0, 0.2, 0.4]) {
    let into = 0, out = 0, longestOut = 0, run = 0;
    for (let t = 0; t < CYCLE_MS * 3; t += 50) {
      const v = visit(p, t);
      if (v) { run = 0; into = Math.max(into, v.into + v.left); }
      else { out += 50; run += 50; longestOut = Math.max(longestOut, run); }
    }
    assert.ok(into >= 8000, `p ${p}: visits last ${into}`);
    assert.ok(longestOut >= 5000, `p ${p}: out for ${longestOut}`);
    assert.ok(out > 0);
  }
  const v = visit(0, 0)!;
  assert.equal(v.into, 0);
  assert.equal(v.k, 0);
  assert.equal(visit(0, CYCLE_MS)!.k, 1);
  assert.equal(visit(0, CYCLE_MS - 1), null);
});

test('each visit starts off the screen at a side and ends off the screen at a side, never over what is kept clear', () => {
  for (let s = 0; s < 20; s++) for (const p of [0, 0.2, 0.4]) {
    const id = `v${s}`;
    for (let c = 0; c < 3; c++) {
      let start: number | null = null, end = 0;
      for (let t = c * CYCLE_MS; t < (c + 1) * CYCLE_MS; t += 25) {
        const a = appear(id, t, p, AREA);
        if (a) {
          if (start === null) start = t;
          end = t;
          assert.ok(!hits(sprite(a), AREA.avoid!), `${id} p ${p} t ${t} over the code`);
        }
      }
      assert.equal(start, c * CYCLE_MS);
      const first = appear(id, start!, p, AREA)!, last = appear(id, end, p, AREA)!;
      assert.ok(first.x <= -SPRITE + 1 || first.x >= AREA.width - 1, `comes in at ${first.x}`);
      assert.ok(last.x <= -SPRITE + 40 || last.x >= AREA.width - 40, `goes out at ${last.x}`);
    }
  }
});

test('it leaves by the nearer side, from where it was, at a pace the eye follows', () => {
  const id = 'visitor', p = 0.2;
  let last: { x: number; y: number } | null = null, top = 0, out = 0;
  for (let t = 0; t < CYCLE_MS * 3; t += 40) {
    const a = appear(id, t, p, AREA);
    if (a && last) top = Math.max(top, Math.hypot(a.x - last.x, a.y - last.y) / 0.04);
    const v = visit(p, t);
    if (a && v && v.left < EXIT_MS) { // on its way out: it only gets nearer to the side it is going to
      const side = a.x + SPRITE / 2 < AREA.width / 2 ? 'left' : 'right';
      if (out === 0) out = side === 'left' ? 1 : 2;
      assert.equal(out, side === 'left' ? 1 : 2, 'does not change its mind');
    } else out = 0;
    last = a;
  }
  assert.ok(top <= 260, `${top} points a second`);
});

test('each visit walks its own way, the same way every time', () => {
  assert.deepEqual(appear('a', 9000, 0.2, AREA), appear('a', 9000, 0.2, AREA));
  assert.notDeepEqual(appear('a', 9000, 0.2, AREA), appear('a', CYCLE_MS + 9000, 0.2, AREA));
});

test('with reduced motion a creature stands where it stands during a visit and is not there in between', () => {
  const spot = stand('q', AREA);
  assert.deepEqual(standing('q', 0, 0, AREA), spot);
  assert.equal(standing('q', CYCLE_MS - 1, 0, AREA), null);
  assert.deepEqual(standing('q', 12_345, 1, AREA), spot);
  assert.equal(standing('q', 0, 0, { ...AREA, avoid: { x: 0, y: 0, w: 390, h: 780 } }), null);
});

test('a round is short enough for a creature to come back often: 20 seconds, a visit of at least 8 of them', () => {
  assert.equal(CYCLE_MS, 20_000);
  let on = 0;
  for (let t = 0; t < CYCLE_MS; t += 50) if (visit(0, t)) on += 50;
  assert.equal(on, 8000);
});
