// One microphone for several users: the greeting and the feedback each start and stop listening, and the sound side is stopped only when
// the last of them has stopped. A start that is refused is not counted. No React Native imports, so it is tested in Node (test/wiring.test.ts).
import type { Ears } from './hello.ts';

export function shareEars(ears: Ears): Ears {
  let users = 0;
  return {
    ...ears,
    listen() {
      if (users === 0) ears.listen();
      users++;
    },
    // Whoever notices that the microphone has gone dead may start it again for all of them.
    revive() {
      if (users === 0) return;
      ears.stop();
      ears.listen();
    },
    stop() {
      if (users === 0) return;
      users--;
      if (users === 0) ears.stop();
    },
  };
}
