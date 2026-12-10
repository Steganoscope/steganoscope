// steganoscope://scan and https://steganoscope.app/SCAN open the camera. So does expo-sharing's
// steganoscope://expo-sharing for a file shared from another app, which _layout.tsx then broadcasts.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    return /^(steganoscope:\/\/|https:\/\/steganoscope\.app\/)?\/?(scan|expo-sharing)\/?$/i.test(path) ? '/' : path;
  } catch {
    return '/';
  }
}
