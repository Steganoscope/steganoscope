// How steadily a broadcast drew its codes, for the send log: each second, when every code was drawn (to line up
// with the codes the other phone read), the longest gap between two, how many came late (more than half a slot
// after they were due), and the longest a code took to make. No React Native imports, so it is tested in Node.
export type Pace = { count: number; first: number; offsets: string; longest: number; late: number; slowest: number };

export class Pacing {
  private times: number[] = [];
  private gaps: number[] = [];
  private last: number | null = null;
  private slowest = 0;

  // A code was drawn at `now` (milliseconds), and took `made` to make.
  step(now: number, made: number) {
    if (this.last !== null) {
      this.gaps.push(now - this.last);
    }
    this.last = now;
    this.times.push(now);
    this.slowest = Math.max(this.slowest, made);
  }

  // What the second was like, given the time one code is meant to stay (`slot`, in milliseconds); starts the next.
  flush(slot: number): Pace {
    const first = this.times[0] ?? 0;
    const pace = {
      count: this.times.length, first, offsets: this.times.map(t => Math.round(t - first)).join(' '),
      longest: Math.round(Math.max(0, ...this.gaps)), late: this.gaps.filter(g => g > slot * 1.5).length, slowest: Math.round(this.slowest),
    };
    this.times = [];
    this.gaps = [];
    this.slowest = 0;
    return pace;
  }
}
