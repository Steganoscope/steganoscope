// The stages of the Record screen. No React Native imports, so it is tested in Node (test/recording.test.ts).
export type Stage = 'idle' | 'recording' | 'recorded';
export type Event = 'record' | 'stop' | 'again';
export type Button = 'record' | 'stop' | 'again' | 'send' | 'play';

export function step(stage: Stage, event: Event): Stage {
  if (stage === 'idle' && event === 'record') return 'recording';
  if (stage === 'recording' && event === 'stop') return 'recorded';
  if (stage === 'recorded' && event === 'again') return 'idle';
  return stage;
}

// What the screen offers, in the order it is laid out: a take that is done can be redone, broadcast or heard.
export function buttons(stage: Stage): Button[] {
  return stage === 'idle' ? ['record'] : stage === 'recording' ? ['stop'] : ['again', 'send', 'play'];
}
