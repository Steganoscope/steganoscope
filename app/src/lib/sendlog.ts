// A line for what a broadcast did, for measuring it afterwards, in the same way as the scan log does for what
// was received: how long a photo or sound took to make ready, how big it came out, the speed and density
// set, and how many codes were shown each second. Written to a file only in builds made with
// STEGANOSCOPE_STATS=1 (lib/sendlogfile.ts). No React Native imports, so it is tested in Node.
//
// Columns: ms (the clock, in milliseconds since 1970), event, and three values whose meaning depends on it:
//   look, strips, prepare   a = how long it took, in milliseconds
//   ready                   a = bytes, b = pieces, c = type
//   start                   a = bytes, b = pieces, c = type (the broadcast screen opened)
//   settings                a = codes a second, b = bytes a code
//   sent                    a = codes shown in the last second
//   pace                    a = the longest gap between two codes, b = how many came late, c = the longest a code took to make (ms)
//   draws                   a = the clock when the first of the last second's codes was drawn, b = how many, c = when each
//                           was drawn, in milliseconds after the first, separated by spaces
//   nosound                 a = why the sound of a clip was left out (it has none, or it could not be read)
//   hello                   a = a step of the greeting (setting up, started, session, chirped, listened, heard, worked, gave up), b = its detail
//   session                 a = what the sound was for (playing), b = how the phone's sound was set up then (category, mode, rate, volume, route)
//   stall                   a = how long the JavaScript thread was held up, in milliseconds (more than 120 above its timer's)
//   signing                 a = 1 when the broadcast is signed, 0 when it is not, b = why not
//   link                    a = what feedback did (sender or reader idle, listening, stopped; heard, said, waiting), b = its detail
//   screen                  a = the screen that came to the front (its path)
//   left                    a = the screen that was removed, b = how (back button, swipe or system back, replaced, or the action's name)
//   tap                     a = the button that was pressed (Broadcast on the message screen)
//   stop
const MAX_LINES = 20000;

export class SendLog {
  // The log being kept now, so that any screen can add to it.
  static active: SendLog | null = null;
  static note(what: string, a: number | string = '', b: number | string = '', c: number | string = '') {
    SendLog.active?.add(Date.now(), what, a, b, c);
  }

  private lines = ['ms,event,a,b,c'];
  // Called with the whole text after every line, to keep a file up to date.
  sink?: (text: string) => void;

  add(now: number, what: string, a: number | string = '', b: number | string = '', c: number | string = '') {
    if (this.lines.length >= MAX_LINES) return;
    this.lines.push(`${now},${what},${a},${b},${c}`);
    this.sink?.(this.text());
  }

  get count() { return this.lines.length - 1; }

  text() { return this.lines.join('\n') + '\n'; }
}
