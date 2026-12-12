// The phone's signing key, kept in secure hardware: the app's own small native module. The key is an ECDSA P-256
// key made on the phone (Secure Enclave on iPhone, StrongBox or the trusted environment on Android). It cannot be
// exported. It signs one small message per broadcast; the rest of a transfer is signed by a throwaway key elsewhere.
// The iOS Simulator has no secure hardware and uses a software key, so that what needs a key can be tried there; a
// phone never does.
import { requireOptionalNativeModule } from 'expo';

export type Keys = {
  // The phone's public key as a compressed SEC1 point: exactly 33 bytes. Makes the key on first use. Rejects when
  // the phone has no secure hardware.
  publicKey(): Promise<Uint8Array>;
  // ECDSA P-256 over the SHA-256 of `message` (at most 1 MiB), as raw r||s: exactly 64 bytes. Rejects when the phone
  // has no secure hardware.
  sign(message: Uint8Array): Promise<Uint8Array>;
  // Checks a signature against any P-256 public key (33 bytes compressed or 65 bytes uncompressed) and a raw 64-byte
  // signature. Anything malformed gives false; it does not throw.
  verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): Promise<boolean>;
  // True when the key lives in the Secure Enclave, StrongBox or the trusted environment; false for the Simulator's
  // software key, and where there is no key at all.
  isHardware(): Promise<boolean>;
};

export default requireOptionalNativeModule<Keys>('SteganoscopeKeys');
