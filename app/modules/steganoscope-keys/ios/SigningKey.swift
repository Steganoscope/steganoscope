// The phone's signing key and the checks around it, with no dependency on the Expo runtime.
// The key is an ECDSA P-256 key. Where it lives is a small replaceable part (`KeySource`), and how its opaque
// handle is kept between runs is another (`KeyStore`). A phone uses a Secure Enclave key whose handle sits in the
// Keychain; the Simulator, which has no Secure Enclave, uses a software key kept in the Keychain, so that what needs
// a key can be tried there. A phone never falls back to a software key. Public keys are 33-byte compressed SEC1 points, signatures are raw r||s (64 bytes), and the signed
// digest is SHA-256 of the message.
import CryptoKit
import Foundation
import Security

enum SigningKeyError: Error, LocalizedError {
  case noHardware
  case tooLarge
  case unusable
  case keychain(OSStatus)
  case enclave

  var errorDescription: String? {
    switch self {
    case .noHardware: return "This device has no Secure Enclave, so it cannot hold a signing key."
    case .tooLarge: return "The message is longer than \(SigningKey.maxMessage) bytes."
    case .unusable: return "The stored signing key cannot be used on this device."
    case .keychain(let status): return "The Keychain refused the signing key (status \(status))."
    case .enclave: return "The Secure Enclave could not make or use the signing key."
    }
  }
}

// A key that can sign. `publicKey` is compressed SEC1 (33 bytes); `sign` returns raw r||s (64 bytes).
protocol Signer {
  var publicKey: Data { get }
  func sign(_ message: Data) throws -> Data
}

// Where a key comes from: made fresh, or restored from the opaque handle it gave when it was made.
protocol KeySource {
  var isHardware: Bool { get }
  func create() throws -> (signer: Signer, handle: Data)
  func restore(_ handle: Data) throws -> Signer
}

// Keeps the one handle between runs. `add` returns false, and stores nothing, when a handle is already there.
// `replace` puts a handle in the place of the one kept, which only a key in software may ask for.
protocol KeyStore {
  func read() throws -> Data?
  func add(_ handle: Data) throws -> Bool
  func replace(_ handle: Data) throws
}

private struct CryptoKitSigner: Signer {
  let publicKey: Data
  let signWith: (Data) throws -> P256.Signing.ECDSASignature
  func sign(_ message: Data) throws -> Data { try signWith(message).rawRepresentation }
}

// A P-256 key inside the Secure Enclave. Its `dataRepresentation` can only be used by this device's enclave.
struct SecureEnclaveSource: KeySource {
  var isHardware: Bool { SecureEnclave.isAvailable }

  func create() throws -> (signer: Signer, handle: Data) {
    guard isHardware else { throw SigningKeyError.noHardware }
    guard let access = SecAccessControlCreateWithFlags(
      nil, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, .privateKeyUsage, nil)
    else { throw SigningKeyError.enclave }
    do {
      let key = try SecureEnclave.P256.Signing.PrivateKey(accessControl: access)
      return (Self.signer(key), key.dataRepresentation)
    } catch { throw SigningKeyError.enclave }
  }

  func restore(_ handle: Data) throws -> Signer {
    guard isHardware else { throw SigningKeyError.noHardware }
    do { return Self.signer(try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: handle)) }
    catch { throw SigningKeyError.unusable }
  }

  private static func signer(_ key: SecureEnclave.P256.Signing.PrivateKey) -> Signer {
    CryptoKitSigner(
      publicKey: key.publicKey.compressedRepresentation, signWith: { try key.signature(for: $0) })
  }
}

// A P-256 key in software, for the Simulator only. Its handle is the key itself, so whoever can read the Keychain item
// has the key: it proves nothing about who holds it, and `isHardware` says so.
struct SoftwareSource: KeySource {
  var isHardware: Bool { false }

  func create() throws -> (signer: Signer, handle: Data) {
    let key = P256.Signing.PrivateKey()
    return (Self.signer(key), key.rawRepresentation)
  }

  func restore(_ handle: Data) throws -> Signer {
    do { return Self.signer(try P256.Signing.PrivateKey(rawRepresentation: handle)) }
    catch { throw SigningKeyError.unusable }
  }

  private static func signer(_ key: P256.Signing.PrivateKey) -> Signer {
    CryptoKitSigner(
      publicKey: key.publicKey.compressedRepresentation, signWith: { try key.signature(for: $0) })
  }
}

// One generic-password Keychain item, readable after the first unlock, never backed up, moved to another device or
// synchronized.
struct KeychainStore: KeyStore {
  var service = "steganoscope.signing-key"
  var account = "signing-key"

  private var match: [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
      kSecAttrSynchronizable as String: false,
    ]
  }

  func read() throws -> Data? {
    var query = match
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess else { throw SigningKeyError.keychain(status) }
    guard let data = result as? Data, !data.isEmpty else { throw SigningKeyError.unusable }
    return data
  }

  func add(_ handle: Data) throws -> Bool {
    var item = match
    item[kSecValueData as String] = handle
    item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    let status = SecItemAdd(item as CFDictionary, nil)
    if status == errSecDuplicateItem { return false }
    guard status == errSecSuccess else { throw SigningKeyError.keychain(status) }
    return true
  }

  func replace(_ handle: Data) throws {
    let status = SecItemUpdate(match as CFDictionary, [kSecValueData as String: handle] as CFDictionary)
    guard status == errSecSuccess else { throw SigningKeyError.keychain(status) }
  }
}

final class SigningKey {
  static let maxMessage = 1 << 20
  static let signatureSize = 64

  // The key of the Simulator is in software and the key of a phone is in the Secure Enclave, never in software.
  static func source(simulator: Bool) -> KeySource {
    simulator ? SoftwareSource() : SecureEnclaveSource()
  }

  // The device's key, its handle in the Keychain.
  static let device: SigningKey = {
    #if targetEnvironment(simulator)
    let simulator = true
    #else
    let simulator = false
    #endif
    return SigningKey(source: source(simulator: simulator), store: KeychainStore())
  }()

  private let source: KeySource
  private let store: KeyStore
  private let lock = NSLock()
  private var signer: Signer?

  init(source: KeySource, store: KeyStore) {
    self.source = source
    self.store = store
  }

  var isHardware: Bool { source.isHardware }

  // The public key, compressed (33 bytes). Makes the key the first time.
  func publicKey() throws -> Data { try load().publicKey }

  // Raw r||s (64 bytes) over SHA-256 of `message`.
  func sign(_ message: Data) throws -> Data {
    guard message.count <= Self.maxMessage else { throw SigningKeyError.tooLarge }
    let signature = try load().sign(message)
    guard signature.count == Self.signatureSize else { throw SigningKeyError.enclave }
    return signature
  }

  // Holds the lock, so that two callers never make two keys. A key made by another process in the meantime wins.
  private func load() throws -> Signer {
    lock.lock()
    defer { lock.unlock() }
    if let signer = signer { return signer }
    let found: Signer
    if let handle = try store.read() {
      do {
        found = try source.restore(handle)
      } catch SigningKeyError.unusable where !source.isHardware {
        // A software key (the Simulator's) that an older build left unreadable is made again. A key in hardware is never replaced:
        // that would change the identity of the phone.
        let made = try source.create()
        try store.replace(made.handle)
        found = made.signer
      }
    } else {
      let made = try source.create()
      if try store.add(made.handle) {
        found = made.signer
      } else if let handle = try store.read() {
        found = try source.restore(handle)
      } else {
        throw SigningKeyError.unusable
      }
    }
    signer = found
    return found
  }

  // Any 33-byte compressed or 65-byte uncompressed P-256 public key, a raw 64-byte signature and a message of at
  // most 1 MiB. Anything else, and a point that is not on the curve, gives false.
  static func verify(publicKey: Data, message: Data, signature: Data) -> Bool {
    guard message.count <= maxMessage, signature.count == signatureSize else { return false }
    let key: P256.Signing.PublicKey?
    switch publicKey.count {
    case 33: key = try? P256.Signing.PublicKey(compressedRepresentation: publicKey)
    case 65: key = try? P256.Signing.PublicKey(x963Representation: publicKey)
    default: key = nil
    }
    guard let key = key, let sig = try? P256.Signing.ECDSASignature(rawRepresentation: signature) else { return false }
    return key.isValidSignature(sig, for: message)
  }
}
