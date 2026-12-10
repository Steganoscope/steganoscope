// Receive-side numbers for measuring a transfer: codes scanned per second, codes that added something
// and codes that added nothing. Shown only in builds made with STEGANOSCOPE_STATS=1.
// No React Native imports, so it is tested in Node (test/stats.test.ts).
export type Run = { id: string; n: number; len: number; first: number; last: number; scanned: number; fed: number; useful: number; rank: number };

export class Stats {
  runs = new Map<string, Run>();
  scans = 0; // every callback from the camera, including codes of other things
  private t0 = 0;

  // Call for every string the camera reports. `p` is the progress the inbox returned, or null if it ignored the code.
  scan(now: number, p: { id: string; n: number; len: number; rank: number } | null) {
    if (!this.t0) this.t0 = now;
    this.scans++;
    if (!p) return;
    const r = this.runs.get(p.id) ?? { id: p.id, n: p.n, len: p.len, first: now, last: now, scanned: 0, fed: 0, useful: 0, rank: 0 };
    r.fed++; r.last = now;
    if (p.rank > r.rank) { r.useful++; r.rank = p.rank; }
    this.runs.set(p.id, r);
  }

  // The text shown while codes are coming, with fixed-width fields so it does not shake. Null two
  // seconds after the last code.
  live(now: number): string | null {
    const r = [...this.runs.values()].sort((a, b) => b.last - a.last)[0];
    if (!r || now - r.last > 2000) return null;
    const secs = Math.max(0.5, (r.last - r.first) / 1000), pad = (v: string | number, n: number) => String(v).padStart(n);
    return `${pad((r.fed / secs).toFixed(1), 5)} codes/s  ${pad(r.useful, 5)} got  ${pad(r.fed - r.useful, 5)} seen  ${pad(r.rank, 3)}/${pad(r.n, 3)}`;
  }
}
