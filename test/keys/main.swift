// Checks, on a Mac, how the signing key is made and kept (test/keys.test.mjs compiles and runs it with SigningKey.swift).
import Foundation

var failed = false
func check(_ ok: Bool, _ what: String) { if !ok { failed = true; print("FAIL \(what)") } }

// A store that lives as long as the test, in place of the Keychain.
final class MemoryStore: KeyStore {
  var handle: Data?
  func read() throws -> Data? { handle }
  func replace(_ new: Data) throws { handle = new }
  func add(_ new: Data) throws -> Bool {
    if handle != nil { return false }
    handle = new
    return true
  }
}

// What a phone with no Secure Enclave offers: nothing.
struct NoHardware: KeySource {
  var isHardware: Bool { false }
  func create() throws -> (signer: Signer, handle: Data) { throw SigningKeyError.noHardware }
  func restore(_ handle: Data) throws -> Signer { throw SigningKeyError.noHardware }
}

let message = Data("a header".utf8)

// A software key signs, and what it signs is checked by the same code that checks any phone's.
do {
  let key = SigningKey(source: SoftwareSource(), store: MemoryStore())
  let pub = try key.publicKey()
  check(pub.count == 33, "the public key is 33 bytes")
  let sig = try key.sign(message)
  check(sig.count == SigningKey.signatureSize, "the signature is 64 bytes")
  check(SigningKey.verify(publicKey: pub, message: message, signature: sig), "the signature checks")
  check(!SigningKey.verify(publicKey: pub, message: Data("another".utf8), signature: sig), "the signature does not check for another message")
  check(!key.isHardware, "a software key says it is not in hardware")
}

// The key is made once and kept: a new run with the same store has the same key, another store has another.
do {
  let store = MemoryStore()
  let first = try SigningKey(source: SoftwareSource(), store: store).publicKey()
  let again = try SigningKey(source: SoftwareSource(), store: store).publicKey()
  let other = try SigningKey(source: SoftwareSource(), store: MemoryStore()).publicKey()
  check(first == again, "the key is the same on the next run")
  check(first != other, "another phone has another key")
  let sig = try SigningKey(source: SoftwareSource(), store: store).sign(message)
  check(SigningKey.verify(publicKey: first, message: message, signature: sig), "the kept key signs for the key it showed")
}

// Secure hardware as a stand-in: it makes keys of its own and cannot read any other handle.
struct FakeHardware: KeySource {
  var isHardware: Bool { true }
  func create() throws -> (signer: Signer, handle: Data) { try SoftwareSource().create() }
  func restore(_ handle: Data) throws -> Signer { throw SigningKeyError.unusable }
}

// A kept key that a phone's hardware cannot use is refused, not replaced: replacing it would change the phone's identity.
do {
  let store = MemoryStore()
  store.handle = Data([1, 2, 3])
  do { _ = try SigningKey(source: FakeHardware(), store: store).publicKey(); check(false, "a broken kept key is refused") }
  catch { check((error as? SigningKeyError).map { "\($0)" } == "unusable", "a broken kept key is unusable") }
  check(store.handle == Data([1, 2, 3]), "a broken kept key is left as it was")
}

// A software key kept for the Simulator that cannot be read (left by an older build) is replaced by a new one, kept from then on.
do {
  let store = MemoryStore()
  store.handle = Data([1, 2, 3])
  let key = try SigningKey(source: SoftwareSource(), store: store).publicKey()
  check(key.count == 33, "a broken software key is replaced by a new one")
  check(store.handle != Data([1, 2, 3]) && store.handle?.count == 32, "the new software key is kept")
  check(try SigningKey(source: SoftwareSource(), store: store).publicKey() == key, "the replacement is the key from then on")
}

// A phone with no secure hardware has no key.
do {
  do { _ = try SigningKey(source: NoHardware(), store: MemoryStore()).publicKey(); check(false, "no hardware, no key") }
  catch { check((error as? SigningKeyError).map { "\($0)" } == "noHardware", "no hardware is said as such") }
}

// Which source a device uses: software on the Simulator, the Secure Enclave on a phone, never software there.
check(SigningKey.source(simulator: true) is SoftwareSource, "the Simulator gets a software key")
check(SigningKey.source(simulator: false) is SecureEnclaveSource, "a phone gets the Secure Enclave")
check(!(SigningKey.source(simulator: false) is SoftwareSource), "a phone never gets a software key")

if failed { exit(1) }
print("ok")
