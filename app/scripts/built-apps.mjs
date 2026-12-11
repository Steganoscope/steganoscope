// The apps an Xcode build just made, in the folder Xcode keeps its products in (DerivedData).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Every Steganoscope.app there whose binary is at least as new as `since` (a time in ms).
export function builtApps(derived, since) {
  return readdirSync(derived)
    .filter(name => name.startsWith('Steganoscope-'))
    .map(name => join(derived, name, 'Build/Products/Release-iphoneos/Steganoscope.app'))
    .filter(dir => existsSync(join(dir, 'Steganoscope')) && statSync(join(dir, 'Steganoscope')).mtimeMs >= since);
}
