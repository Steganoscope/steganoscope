#include "containers.hpp"

#include <algorithm>
#include <stdexcept>

#include "monocypher.h"

namespace steganoscope {

namespace {

constexpr size_t ID = 8, NONCE = 24, MAC = 16, HEAD = 1 + ID;

std::runtime_error malformed() { return std::runtime_error("malformed container"); }

const uint8_t *bytesOf(std::string_view s) { return reinterpret_cast<const uint8_t *>(s.data()); }

// HMAC-SHA-256 (RFC 2104), for keys of at most one block.
std::array<uint8_t, 32> hmac(const uint8_t *key, size_t keyLen, const uint8_t *data, size_t len) {
  Bytes inner(64, 0x36), outer(64, 0x5c);
  for (size_t i = 0; i < keyLen; i++) inner[i] ^= key[i], outer[i] ^= key[i];
  inner.insert(inner.end(), data, data + len);
  const auto h = sha256(inner.data(), inner.size());
  outer.insert(outer.end(), h.begin(), h.end());
  return sha256(outer.data(), outer.size());
}

std::array<uint8_t, 32> derive(const Key &key, std::string_view label) {
  return hmac(key.data(), key.size(), bytesOf(label), label.size());
}

// ---- File names and types ---------------------------------------------------------------------

bool isType(std::string_view s) {
  const auto word = [](std::string_view w) {
    return !w.empty() && std::all_of(w.begin(), w.end(), [](char c) {
      return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '.' || c == '+' || c == '-';
    });
  };
  const size_t slash = s.find('/');
  return slash != std::string_view::npos && word(s.substr(0, slash)) && word(s.substr(slash + 1));
}

// As JavaScript's encodeURIComponent, over UTF-8.
std::string percentEncode(std::string_view s) {
  static constexpr char H[] = "0123456789ABCDEF";
  std::string out;
  for (const unsigned char c : s) {
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || std::string_view("-_.!~*'()").find(char(c)) != std::string_view::npos)
      out += char(c);
    else
      out += '%', out += H[c >> 4], out += H[c & 15];
  }
  return out;
}

bool isUtf8(std::string_view s) {
  for (size_t i = 0; i < s.size();) {
    const uint8_t c = uint8_t(s[i]);
    const int extra = c < 0x80 ? 0 : (c >> 5) == 6 ? 1 : (c >> 4) == 14 ? 2 : (c >> 3) == 30 ? 3 : -1;
    if (extra < 0 || i + extra >= s.size()) return false;
    uint32_t v = c & (0xff >> (extra ? extra + 2 : 1));
    for (int k = 1; k <= extra; k++) {
      const uint8_t d = uint8_t(s[i + k]);
      if ((d >> 6) != 2) return false;
      v = (v << 6) | (d & 63);
    }
    static constexpr uint32_t LEAST[] = {0, 0x80, 0x800, 0x10000};
    if (v < LEAST[extra] || v > 0x10ffff || (v >= 0xd800 && v <= 0xdfff)) return false;
    i += extra + 1;
  }
  return true;
}

std::string percentDecode(std::string_view s) {
  const auto digit = [](char c) -> int {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
  };
  std::string out;
  for (size_t i = 0; i < s.size(); i++) {
    if (s[i] != '%') { out += s[i]; continue; }
    if (i + 2 >= s.size() || digit(s[i + 1]) < 0 || digit(s[i + 2]) < 0) throw malformed();
    out += char(digit(s[i + 1]) * 16 + digit(s[i + 2]));
    i += 2;
  }
  if (!isUtf8(out)) throw malformed();
  return out;
}

}  // namespace

// ---- Files ------------------------------------------------------------------------------------

Bytes packFile(std::string_view name, std::string_view mime, const uint8_t *data, size_t len) {
  const std::string meta = std::string(isType(mime) ? mime : "application/octet-stream") + ' ' + percentEncode(name) + '\n';
  Bytes out;
  out.reserve(1 + meta.size() + len);
  out.push_back(TAG_FILE);
  out.insert(out.end(), meta.begin(), meta.end());
  out.insert(out.end(), data, data + len);
  return out;
}

FileItem openFile(const Bytes &c) {
  if (c.empty() || c[0] != TAG_FILE) throw std::runtime_error("unknown container type");
  const auto nl = std::find(c.begin() + 1, c.end(), '\n');
  if (nl == c.end()) throw malformed();
  const std::string meta(c.begin() + 1, nl);
  const size_t sp = meta.find(' ');
  FileItem f;
  f.mime = meta.substr(0, sp);
  if (!isType(f.mime)) f.mime = "application/octet-stream";
  if (sp != std::string::npos) f.name = percentDecode(std::string_view(meta).substr(sp + 1, meta.find(' ', sp + 1) - sp - 1));
  if (f.name.empty()) f.name = "file";
  f.bytes.assign(nl + 1, c.end());
  return f;
}

// ---- Sealed containers ------------------------------------------------------------------------

std::array<uint8_t, 8> keyId(const Key &key) {
  static constexpr std::string_view KEY_DOMAIN("steganoscope key\0", 17);
  Bytes in(KEY_DOMAIN.begin(), KEY_DOMAIN.end());
  in.insert(in.end(), key.begin(), key.end());
  const auto h = sha256(in.data(), in.size());
  std::array<uint8_t, 8> id;
  std::copy_n(h.begin(), id.size(), id.begin());
  return id;
}

Bytes seal(const Key &key, const Bytes &inner) {
  const auto id = keyId(key);
  auto iv = derive(key, "steganoscope iv"), enc = derive(key, "steganoscope enc");
  const auto nonce = hmac(iv.data(), iv.size(), inner.data(), inner.size());
  Bytes out(HEAD + NONCE + inner.size() + MAC);
  out[0] = TAG_SEALED;
  std::copy(id.begin(), id.end(), out.begin() + 1);
  std::copy_n(nonce.begin(), NONCE, out.begin() + HEAD);
  uint8_t *cipher = out.data() + HEAD + NONCE;
  crypto_aead_lock(cipher, cipher + inner.size(), enc.data(), out.data() + HEAD, out.data(), HEAD, inner.data(), inner.size());
  crypto_wipe(iv.data(), iv.size());
  crypto_wipe(enc.data(), enc.size());
  return out;
}

std::optional<Bytes> unseal(const Bytes &c, const std::vector<Key> &keys) {
  if (c.size() < HEAD + NONCE + MAC || c[0] != TAG_SEALED) throw malformed();
  const auto key = std::find_if(keys.begin(), keys.end(), [&](const Key &k) {
    const auto id = keyId(k);
    return std::equal(id.begin(), id.end(), c.begin() + 1);
  });
  if (key == keys.end()) return std::nullopt;
  auto enc = derive(*key, "steganoscope enc");
  Bytes out(c.size() - HEAD - NONCE - MAC);
  const uint8_t *cipher = c.data() + HEAD + NONCE;
  const int bad = crypto_aead_unlock(out.data(), cipher + out.size(), enc.data(), c.data() + HEAD, c.data(), HEAD, cipher, out.size());
  crypto_wipe(enc.data(), enc.size());
  if (bad) throw std::runtime_error("sealed container does not authenticate");
  return out;
}

// ---- Units of the streaming transfer ------------------------------------------------------------

namespace {

constexpr uint8_t UNIT_PLAIN = 0, UNIT_SEALED = 1;
constexpr size_t SUM = 8, NAME = 60;

// Tag, transfer and position: what a unit is tied to.
Bytes tie(uint8_t tag, const TransferId &transfer, uint32_t unit) {
  Bytes out{tag};
  out.insert(out.end(), transfer.begin(), transfer.end());
  for (int i = 3; i >= 0; i--) out.push_back(uint8_t(unit >> (8 * i)));
  return out;
}

std::array<uint8_t, 32> checksum(const TransferId &transfer, uint32_t unit, const uint8_t *data, size_t len) {
  Bytes in = tie(UNIT_PLAIN, transfer, unit);
  in.insert(in.end(), data, data + len);
  return sha256(in.data(), in.size());
}

// A decimal number of at most seven digits, up to the next space or the end.
uint32_t headerNumber(const std::string &s, size_t &p) {
  const size_t start = p;
  uint32_t v = 0;
  while (p < s.size() && s[p] >= '0' && s[p] <= '9' && p - start < 7) v = v * 10 + uint32_t(s[p++] - '0');
  if (p == start || (p < s.size() && s[p] != ' ')) throw malformed();
  if (p < s.size()) p++;
  return v;
}

}  // namespace

Bytes packHeader(const Header &h) {
  std::string name = h.name;
  if (name.size() > NAME) {
    size_t end = NAME;
    while (end && (uint8_t(name[end]) >> 6) == 2) end--;  // not in the middle of a character
    name.resize(end);
  }
  const std::string wave = h.wave.empty() ? "-" : hex(h.wave.data(), std::min(h.wave.size(), MAX_WAVE));
  const std::string line = std::string(isType(h.mime) && h.mime.size() <= 80 ? h.mime : "application/octet-stream") + ' ' + percentEncode(name) + ' ' +
                           std::to_string(h.segments) + ' ' + std::to_string(h.width) + ' ' + std::to_string(h.height) + ' ' +
                           std::to_string(h.strip) + ' ' + wave + '\n';
  Bytes out(line.begin(), line.end());
  out.insert(out.end(), h.content.begin(), h.content.end());
  return out;
}

Header openHeader(const Bytes &unit) {
  const auto nl = std::find(unit.begin(), unit.end(), '\n');
  if (nl == unit.end()) throw malformed();
  const std::string line(unit.begin(), nl);
  const size_t a = line.find(' '), b = a == std::string::npos ? a : line.find(' ', a + 1);
  if (b == std::string::npos) throw malformed();
  Header h;
  h.mime = line.substr(0, a);
  if (!isType(h.mime)) h.mime = "application/octet-stream";
  h.name = percentDecode(std::string_view(line).substr(a + 1, b - a - 1));
  if (h.name.empty()) h.name = "file";
  size_t p = b + 1;
  h.segments = headerNumber(line, p), h.width = headerNumber(line, p), h.height = headerNumber(line, p), h.strip = headerNumber(line, p);
  const std::string wave = line.substr(p);
  if (wave != "-") {
    if (wave.empty() || wave.size() % 2 || wave.size() > 2 * MAX_WAVE || wave.find_first_not_of("0123456789ABCDEF") != std::string::npos) throw malformed();
    for (size_t i = 0; i < wave.size(); i += 2) h.wave.push_back(uint8_t(std::stoi(wave.substr(i, 2), nullptr, 16)));
  }
  h.content.assign(nl + 1, unit.end());
  return h;
}

Bytes sealUnit(const Key *key, const TransferId &transfer, uint32_t unit, const Bytes &plain) {
  if (!key) {
    const auto sum = checksum(transfer, unit, plain.data(), plain.size());
    Bytes out{UNIT_PLAIN};
    out.insert(out.end(), sum.begin(), sum.begin() + SUM);
    out.insert(out.end(), plain.begin(), plain.end());
    return out;
  }
  const Bytes ad = tie(UNIT_SEALED, transfer, unit);
  auto iv = derive(*key, "steganoscope iv"), enc = derive(*key, "steganoscope enc");
  Bytes seen = ad;
  seen.insert(seen.end(), plain.begin(), plain.end());
  const auto nonce = hmac(iv.data(), iv.size(), seen.data(), seen.size());
  Bytes out(1 + NONCE + plain.size() + MAC);
  out[0] = UNIT_SEALED;
  std::copy_n(nonce.begin(), NONCE, out.begin() + 1);
  uint8_t *cipher = out.data() + 1 + NONCE;
  crypto_aead_lock(cipher, cipher + plain.size(), enc.data(), out.data() + 1, ad.data(), ad.size(), plain.data(), plain.size());
  crypto_wipe(iv.data(), iv.size());
  crypto_wipe(enc.data(), enc.size());
  return out;
}

Bytes openUnit(const Bytes &c, const std::vector<Key> &keys, const TransferId &transfer, uint32_t unit) {
  if (c.size() >= 1 + SUM && c[0] == UNIT_PLAIN) {
    const auto sum = checksum(transfer, unit, c.data() + 1 + SUM, c.size() - 1 - SUM);
    if (!std::equal(sum.begin(), sum.begin() + SUM, c.begin() + 1)) throw std::runtime_error("damaged");
    return Bytes(c.begin() + 1 + SUM, c.end());
  }
  if (c.size() < 1 + NONCE + MAC || c[0] != UNIT_SEALED) throw malformed();
  const Bytes ad = tie(UNIT_SEALED, transfer, unit);
  Bytes out(c.size() - 1 - NONCE - MAC);
  const uint8_t *cipher = c.data() + 1 + NONCE;
  // Nothing on the wire says which key: each is tried, the current one first.
  for (const Key &key : keys) {
    auto enc = derive(key, "steganoscope enc");
    const int bad = crypto_aead_unlock(out.data(), cipher + out.size(), enc.data(), c.data() + 1, ad.data(), ad.size(), cipher, out.size());
    crypto_wipe(enc.data(), enc.size());
    if (!bad) return out;
  }
  throw std::runtime_error("damaged, or sealed with a key this build does not have");
}

FileItem openContainer(const Bytes &c, const std::vector<Key> &keys) {
  if (c.empty() || c[0] != TAG_SEALED) return openFile(c);
  const auto inner = unseal(c, keys);
  if (!inner) throw std::runtime_error("sealed with a key this build does not have");
  return openFile(*inner);
}

}  // namespace steganoscope
