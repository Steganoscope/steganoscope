// When the phone lets go of its microphone: the greeting listens to the room, and the system's camera, a played sound or clip and the
// camera permission prompt each need the sound hardware to themselves. The system camera records its own sound with a video, and records none
// while this app's microphone session is open.
export function standsDown(s: { asking: boolean; mime: string | undefined; taking: boolean }): boolean {
  return s.asking || s.taking || /^(audio|video)\//.test(s.mime ?? '');
}
