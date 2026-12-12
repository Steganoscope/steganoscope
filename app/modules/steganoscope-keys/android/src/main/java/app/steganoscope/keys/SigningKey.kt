// The phone's signing key and the checks around it, with no dependency on the Expo runtime.
// The key is an ECDSA P-256 key in the Android Keystore, in StrongBox when the phone has it and otherwise in the
// trusted environment; a key that would be held in software is refused. Public keys are 33-byte compressed SEC1
// points, signatures are raw r||s (64 bytes), and the signed digest is SHA-256 of the message.
package app.steganoscope.keys

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.ProviderException
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec

class KeyException(message: String) : Exception(message)

object SigningKey {
  const val ALIAS = "steganoscope.signing-key"
  const val MAX_MESSAGE = 1 shl 20
  private const val SIGNATURE_SIZE = 64

  private val lock = Any()

  private val P = BigInteger("ffffffff00000001000000000000000000000000ffffffffffffffffffffffff", 16)
  private val B = BigInteger("5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b", 16)
  private val THREE = BigInteger.valueOf(3)

  private fun keyStore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  private fun spec(strongBox: Boolean): KeyGenParameterSpec {
    val builder = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
      .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
      .setDigests(KeyProperties.DIGEST_SHA256)
    if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) builder.setIsStrongBoxBacked(true)
    return builder.build()
  }

  // StrongBox first; a phone without it throws StrongBoxUnavailableException (a ProviderException), and the key is
  // then made without it.
  private fun generate(): PrivateKey {
    val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
    return try {
      generator.initialize(spec(true))
      generator.generateKeyPair().private
    } catch (e: ProviderException) {
      generator.initialize(spec(false))
      generator.generateKeyPair().private
    }
  }

  private fun inHardware(key: PrivateKey): Boolean = try {
    val info = KeyFactory.getInstance(key.algorithm, "AndroidKeyStore").getKeySpec(key, KeyInfo::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      info.securityLevel == KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT ||
        info.securityLevel == KeyProperties.SECURITY_LEVEL_STRONGBOX
    } else {
      @Suppress("DEPRECATION")
      info.isInsideSecureHardware
    }
  } catch (e: Exception) {
    false
  }

  // The key, made on first use. A key that turns out to be held in software is deleted again and refused.
  private fun hardwareKey(): PrivateKey = synchronized(lock) {
    val store = keyStore()
    val existing = store.getKey(ALIAS, null) as? PrivateKey
    val key = existing ?: generate()
    if (!inHardware(key)) {
      if (existing == null) store.deleteEntry(ALIAS)
      throw KeyException("This device has no secure hardware to hold a signing key.")
    }
    key
  }

  // True when the key is, or can be made, in StrongBox or the trusted environment. Makes the key if there is none.
  fun isHardware(): Boolean = try {
    hardwareKey()
    true
  } catch (e: Exception) {
    false
  }

  // The public key, compressed (33 bytes). Makes the key the first time.
  fun publicKey(): ByteArray {
    hardwareKey()
    val key = keyStore().getCertificate(ALIAS)?.publicKey as? ECPublicKey
      ?: throw KeyException("The signing key has no public key.")
    return compress(key.w)
  }

  // Raw r||s (64 bytes) over SHA-256 of `message`.
  fun sign(message: ByteArray): ByteArray {
    if (message.size > MAX_MESSAGE) throw KeyException("The message is longer than $MAX_MESSAGE bytes.")
    val key = hardwareKey()
    val signer = Signature.getInstance("SHA256withECDSA")
    signer.initSign(key)
    signer.update(message)
    return derToRaw(signer.sign()) ?: throw KeyException("The keystore made a signature that cannot be read.")
  }

  // Any 33-byte compressed or 65-byte uncompressed P-256 public key, a raw 64-byte signature and a message of at
  // most 1 MiB. Anything else, and a point that is not on the curve, gives false.
  fun verify(publicKey: ByteArray, message: ByteArray, signature: ByteArray): Boolean {
    if (message.size > MAX_MESSAGE || signature.size != SIGNATURE_SIZE) return false
    return try {
      val point = decodePoint(publicKey) ?: return false
      val key = KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(point, curve()))
      val checker = Signature.getInstance("SHA256withECDSA")
      checker.initVerify(key)
      checker.update(message)
      checker.verify(rawToDer(signature))
    } catch (e: Exception) {
      false
    }
  }

  private fun curve(): ECParameterSpec =
    AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }
      .getParameterSpec(ECParameterSpec::class.java)

  // y^2 = x^3 - 3x + b (mod p)
  private fun rhs(x: BigInteger): BigInteger = x.pow(3).subtract(x.multiply(THREE)).add(B).mod(P)

  private fun fixed32(v: BigInteger): ByteArray {
    val raw = v.toByteArray()
    val start = if (raw.size == 33 && raw[0].toInt() == 0) 1 else 0
    val length = raw.size - start
    if (length > 32) throw KeyException("A number is too large for 32 bytes.")
    val out = ByteArray(32)
    System.arraycopy(raw, start, out, 32 - length, length)
    return out
  }

  private fun compress(point: ECPoint): ByteArray {
    val out = ByteArray(33)
    out[0] = if (point.affineY.testBit(0)) 3 else 2
    System.arraycopy(fixed32(point.affineX), 0, out, 1, 32)
    return out
  }

  // A point on the curve from 33 compressed or 65 uncompressed bytes, or null. p is 3 mod 4, so a square root is
  // rhs^((p+1)/4), and it is checked by squaring.
  private fun decodePoint(bytes: ByteArray): ECPoint? {
    if (bytes.size != 33 && bytes.size != 65) return null
    val prefix = bytes[0].toInt()
    val x = BigInteger(1, bytes.copyOfRange(1, 33))
    if (x >= P) return null
    val right = rhs(x)
    if (bytes.size == 33) {
      if (prefix != 2 && prefix != 3) return null
      var y = right.modPow(P.add(BigInteger.ONE).shiftRight(2), P)
      if (y.multiply(y).mod(P) != right) return null
      if (y.testBit(0) != (prefix == 3)) y = P.subtract(y)
      return ECPoint(x, y)
    }
    if (prefix != 4) return null
    val y = BigInteger(1, bytes.copyOfRange(33, 65))
    if (y >= P || y.multiply(y).mod(P) != right) return null
    return ECPoint(x, y)
  }

  // Raw r||s (64 bytes) to DER: SEQUENCE { INTEGER r, INTEGER s }. Each number is at most 33 bytes, so every length
  // fits in one byte.
  internal fun rawToDer(raw: ByteArray): ByteArray {
    require(raw.size == SIGNATURE_SIZE)
    val r = BigInteger(1, raw.copyOfRange(0, 32)).toByteArray()
    val s = BigInteger(1, raw.copyOfRange(32, 64)).toByteArray()
    val out = ByteArray(6 + r.size + s.size)
    out[0] = 0x30
    out[1] = (4 + r.size + s.size).toByte()
    out[2] = 0x02
    out[3] = r.size.toByte()
    System.arraycopy(r, 0, out, 4, r.size)
    out[4 + r.size] = 0x02
    out[5 + r.size] = s.size.toByte()
    System.arraycopy(s, 0, out, 6 + r.size, s.size)
    return out
  }

  // DER to raw r||s, or null when the DER is not exactly one SEQUENCE of two positive INTEGERs that each fit in 32
  // bytes.
  internal fun derToRaw(der: ByteArray): ByteArray? {
    if (der.size < 8 || der.size > 72) return null
    if (der[0].toInt() != 0x30 || (der[1].toInt() and 0xff) != der.size - 2) return null
    val out = ByteArray(SIGNATURE_SIZE)
    var at = 2
    for (half in 0..1) {
      if (at + 2 > der.size || der[at].toInt() != 0x02) return null
      val length = der[at + 1].toInt() and 0xff
      at += 2
      if (length < 1 || at + length > der.size) return null
      if (der[at].toInt() and 0x80 != 0) return null // negative
      var start = at
      var count = length
      while (count > 1 && der[start].toInt() == 0) { start++; count-- }
      if (count > 32) return null
      System.arraycopy(der, start, out, half * 32 + 32 - count, count)
      at += length
    }
    return if (at == der.size) out else null
  }
}
