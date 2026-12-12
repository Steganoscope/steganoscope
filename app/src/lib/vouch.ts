// What a received transfer says about who sent it, as far as it can be checked here. The core opens the units only
// when they are signed by the transfer's own key; this checks the other half: that the key of the sender's phone
// vouched for that transfer key (docs/protocol.md, Signing). A match shows that the pieces and the key belong
// together, and nothing about who holds the phone. No React Native imports, so it is tested in Node (test/vouch.test.ts).
import type { Header } from './engine.ts';

export type Vouch = { signed: false } | { signed: true; sender: Uint8Array };

// Checks an ECDSA P-256 signature (raw, 64 bytes) of `message` against a public key; the keys module has it as `verify`.
export type Verify = (publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array) => Promise<boolean>;

const LABEL = new TextEncoder().encode('steganoscope certificate');
const TRANSFER = 8, KEY = 32, CERTIFICATE = 64;

// What the sender's key signs: the label, the transfer (as the 16 hex digits of its id) and the transfer's own key.
// Null when either is of the wrong size.
export function certificateMessage(id: string, key: Uint8Array): Uint8Array | null {
  if (!/^[0-9a-fA-F]{16}$/.test(id) || key.length !== KEY) return null;
  const m = new Uint8Array(LABEL.length + TRANSFER + KEY);
  m.set(LABEL, 0);
  for (let i = 0; i < TRANSFER; i++) m[LABEL.length + i] = parseInt(id.slice(i * 2, i * 2 + 2), 16);
  m.set(key, LABEL.length + TRANSFER);
  return m;
}

// Signed only when the header names a sender key (33 or 65 bytes), a transfer key and a certificate of the sizes the
// phone's keys make, and the sender's key checks the certificate. Anything else, including a build that cannot check
// (`verify` null) or a check that throws, is not signed; the content is drawn as before.
export async function vouchOf(id: string, header: Header, verify: Verify | null): Promise<Vouch> {
  const { sender, key, certificate } = header;
  if (!verify || (sender.length !== 33 && sender.length !== 65) || key.length !== KEY || certificate.length !== CERTIFICATE) return { signed: false };
  const message = certificateMessage(id, key);
  if (!message) return { signed: false };
  try {
    return (await verify(sender, message, certificate)) ? { signed: true, sender } : { signed: false };
  } catch {
    return { signed: false };
  }
}
