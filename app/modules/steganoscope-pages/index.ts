// The pages of a PDF as pictures: the app's own small native module (iOS only). It draws only a PDF that is plain and whole, within
// bounds, and refuses anything else with an error (see ios/Pages.swift).
import { requireOptionalNativeModule } from 'expo';

type Pages = {
  // How many pages the PDF at `source` has.
  count(source: string): Promise<number>;
  // Draws page `index` (from 0) on white, its longer side `side` pixels (1 to 2048), and writes it to `target` as a PNG, replacing a
  // file already there.
  render(source: string, index: number, side: number, target: string): Promise<void>;
};

// Null where there is no such module (Android).
export default requireOptionalNativeModule<Pages>('SteganoscopePages');
