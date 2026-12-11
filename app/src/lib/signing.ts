// Signing a broadcast with the phone's own key. The key signs one message for the transfer, which names the
// transfer's own key; that key signs every unit (docs/protocol.md, Signing). A phone that cannot do it, because it
// has no secure hardware or its key refuses, broadcasts as before, unsigned. No React Native imports, so it is
// tested in Node (test/signing.test.ts).

// What the core hands out for one transfer (native/src/specs/Transfer.nitro.ts, TransferSigning).
export type Signing = { message(): Uint8Array; vouch(sender: Uint8Array, certificate: Uint8Array): void };

// The phone's key, as the keys module has it (modules/steganoscope-keys).
export type Phone = { publicKey(): Promise<Uint8Array>; sign(message: Uint8Array): Promise<Uint8Array> };

// One line a log can hold: no commas or line breaks, and not long.
const oneLine = (e: unknown) => String((e as Error)?.message ?? e).replace(/[\s,]+/g, ' ').trim().slice(0, 80);

// The signing for a transfer, with the phone's key and signature put in; or null when there is no way to sign it,
// in which case `why` is told the reason, in one line.
export async function vouched<T extends Signing>(
  make: () => T, phone: Phone | null, why: (reason: string) => void = () => {},
): Promise<T | null> {
  if (!phone) { why('no keys module'); return null; }
  try {
    const s = make();
    const sender = await phone.publicKey(), certificate = await phone.sign(s.message());
    if (sender.length !== 33 || certificate.length !== 64) { why('wrong size'); return null; }
    s.vouch(sender, certificate);
    return s;
  } catch (e) {
    why(oneLine(e));
    return null;
  }
}
