// Notes when the app's JavaScript thread was held up: a timer that asks to run every `every` milliseconds finds, when it does, that
// it ran late by more than `over`, and says by how much. What kept the thread busy is read from the lines of the log around the
// note. For builds made for measuring (lib/sendlogfile.ts). No React Native imports, so it is tested in Node.
export type Lag = {
  now(): number;
  after(ms: number, fn: () => void): () => void; // a timer, and how to cancel it
  note(lateMs: number): void;
  every?: number;
  over?: number;
};

// Returns how to stop it.
export function watchLag(d: Lag): () => void {
  const every = d.every ?? 100, over = d.over ?? 120;
  let expected = 0, cancel: (() => void) | null = null;
  const arm = () => { expected = d.now() + every; cancel = d.after(every, tick); };
  const tick = () => {
    const late = d.now() - expected;
    if (late > over) d.note(late);
    arm();
  };
  arm();
  return () => { cancel?.(); cancel = null; };
}
