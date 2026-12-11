// Whether the transfer on the screen is signed, once the phone's key module has checked who vouches for it. Null while
// that is being checked, which is a moment. A build without the key module (or a phone without secure hardware to
// check with) reports it as not signed.
import { useEffect, useState } from 'react';
import keys from '../../modules/steganoscope-keys';
import type { Item } from '../lib/receive.ts';
import { vouchOf, type Vouch } from '../lib/vouch.ts';

export function useVouch(item: Item): Vouch | null {
  const [vouch, setVouch] = useState<{ id: string; vouch: Vouch } | null>(null);
  const { id, header } = item;
  useEffect(() => {
    let live = true;
    const module = keys;
    vouchOf(id, header, module ? (k, m, s) => module.verify(k, m, s) : null).then(v => { if (live) setVouch({ id, vouch: v }); });
    return () => { live = false; };
  }, [id, header]);
  return vouch && vouch.id === id ? vouch.vouch : null;
}

// Who vouches for a received transfer, found now rather than by a screen that shows it (for noting a save).
export const vouchFor = (item: Item): Promise<Vouch> => {
  const module = keys;
  return vouchOf(item.id, item.header, module ? (k, m, sig) => module.verify(k, m, sig) : null);
};
