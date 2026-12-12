// Whether the start screen should open its menu when it is next shown: a screen that was opened from the menu asks for it when it is
// left by going back.
let wanted = false;
export const wantMenu = () => { wanted = true; };
export const takeMenu = () => { const was = wanted; wanted = false; return was; };
