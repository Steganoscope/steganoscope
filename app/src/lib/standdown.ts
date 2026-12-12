// When the phone lets go of its microphone: the greeting listens to the room, and the camera permission prompt and the system's camera each need
// the sound hardware to themselves. The system camera records its own sound with a video, and records none while this app's microphone
// session is open. A sound or a clip being played does not: the player and the greeting share one session (modules/steganoscope-audio), so
// a phone can play what it receives and still hear, and answer, the broadcast it is playing.
export function standsDown(s: { asking: boolean; mime: string | undefined; taking: boolean }): boolean {
  return s.asking || s.taking;
}
