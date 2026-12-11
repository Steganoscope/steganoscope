// The apps an Xcode build just made, in the folder Xcode keeps its products in (DerivedData).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// A phone's build and a Simulator's build are kept in different folders.
const PRODUCTS = ['Release-iphoneos', 'Release-iphonesimulator'];

// Every Steganoscope.app there, for a phone or for the Simulator, whose binary is at least as new as `since` (a time in ms).
export function builtApps(derived, since) {
  return readdirSync(derived)
    .filter(name => name.startsWith('Steganoscope-'))
    .flatMap(name => PRODUCTS.map(products => join(derived, name, 'Build/Products', products, 'Steganoscope.app')))
    .filter(dir => existsSync(join(dir, 'Steganoscope')) && statSync(join(dir, 'Steganoscope')).mtimeMs >= since);
}
