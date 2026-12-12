// Where the screens go. No React Native imports, so it is tested in Node (test/route.test.ts).
export type Next = { dismiss: boolean; to: '/choose' | '/broadcast' };

// After something is ready to send: the screen it goes to, over the one it came from, so that going back returns there. Content that
// arrives from outside the app (shared to it) starts fresh, over whatever was open.
export const after = ({ choosing, fresh }: { choosing: boolean; fresh: boolean }): Next => ({ dismiss: fresh, to: choosing ? '/choose' : '/broadcast' });

// Whether a navigation action that removes a screen is going back: the button, the system's back, or the swipe from the edge.
export const isBack = (type: string) => type === 'GO_BACK' || type === 'POP';

// How a screen was left, in words for the send log: the button, the swipe or the system's back, or what else removed it.
export const leftBy = (type: string) => type === 'GO_BACK' ? 'back button' : type === 'POP' ? 'swipe or system back' : type === 'REPLACE' ? 'replaced' : type;

// Going back to the start screen opens the menu again, where the person came from.
export const backedTo = (previous: string | undefined) => previous === 'index';
