// What the camera screen offers when the camera is not allowed. No React Native imports, so it is tested in Node
// (test/permission.test.ts).
export type CameraAction = 'none' | 'ask' | 'settings';

// A permission the system will not ask about again can only be changed in Settings.
export function cameraAction(p: { granted: boolean; canAskAgain: boolean } | null): CameraAction {
  if (!p || p.granted) return 'none';
  return p.canAskAgain ? 'ask' : 'settings';
}
