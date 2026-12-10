// A line for every code the camera reports, for measuring a transfer afterwards: when (in milliseconds from the first
// line, which says what the clock read then, so that the log can be lined up with the sender's), how long the code was,
// which unit and symbol it carried, and what the engine made of it. Written to a file only in builds made
// with STEGANOSCOPE_STATS=1 (see index.tsx). No React Native imports, so it is tested in Node.
const MAX_LINES = 40000;

export class ScanLog {
  // The log being kept now, so that screens other than the camera can add what took them time.
  static active: ScanLog | null = null;
  static note(what: string, ms: number) { ScanLog.active?.measure(Date.now(), what, ms); }

  private lines = ['ms,event,chars,unit,seed,status'];
  private t0 = 0;
  dirty = false;

  // A code reported by the camera: `status` is what the engine said ('-' if it ignored the code).
  scan(now: number, raw: string, status: string) {
    const f = raw.split('/', 6);
    const mine = f.length >= 5 && f[0].startsWith('STG');
    this.add(now, `code,${raw.length},${mine ? f[2] : ''},${mine ? f[4] : ''},${status}`);
  }

  // Something that happened: 'dismissed', 'complete'.
  event(now: number, what: string) {
    this.add(now, `${what},,,,`);
  }

  // How long something made the user wait, in milliseconds, written in the `chars` column: 'look' (a photo
  // seen in its sizes), 'strips' (the size chosen made ready), 'prepare' (anything else made ready), 'wait' (sound
  // waiting for its next piece).
  measure(now: number, what: string, ms: number) {
    this.add(now, `${what},${Math.round(ms)},,,`);
  }

  private add(now: number, rest: string) {
    if (!this.t0) {
      this.t0 = now;
      this.lines.push(`0,clock,${now},,,`); // what the clock said at the start: the other times count from it
    }
    if (this.lines.length >= MAX_LINES) return;
    this.lines.push(`${now - this.t0},${rest}`);
    this.dirty = true;
  }

  get count() { return this.lines.length - 1; }

  text() {
    this.dirty = false;
    return this.lines.join('\n') + '\n';
  }
}
