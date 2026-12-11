#include "containers.hpp"

#include <algorithm>
#include <stdexcept>

#include "monocypher.h"

namespace steganoscope {

namespace {

constexpr size_t NONCE = 24, MAC = 16;

std::runtime_error malformed() { return std::runtime_error("malformed container"); }

const uint8_t *bytesOf(std::string_view s) { return reinterpret_cast<const uint8_t *>(s.data()); }

std::array<uint8_t, 32> derive(const Key &key, std::string_view label) {
  return hmacSha256(key.data(), key.size(), bytesOf(label), label.size());
}

// ---- Names and types --------------------------------------------------------------------------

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
    else {
      out += '%';
      out += H[c >> 4];
      out += H[c & 15];
    }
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


constexpr uint8_t UNIT_PLAIN = 0, UNIT_SEALED = 1, UNIT_SIGNED = 0x80;  // set on the first byte of a unit that carries a signature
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

// What `levels` may hold, and then only up to MAX_LEVELS.
bool isLevels(std::string_view s) {
  return !s.empty() && s.size() <= MAX_LEVELS && std::all_of(s.begin(), s.end(), [](char c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == ':' || c == ',' || c == '.';
  });
}

}  // namespace

Bytes packHeader(const Header &h) {
  std::string name = h.name;
  if (name.size() > NAME) {
    size_t end = NAME;
    while (end && (uint8_t(name[end]) >> 6) == 2) end--;  // not in the middle of a character
    name.resize(end);
  }
  if (!h.levels.empty() && !isLevels(h.levels)) throw std::invalid_argument("levels out of range");
  const std::string wave = h.wave.empty() ? "-" : hex(h.wave.data(), std::min(h.wave.size(), MAX_WAVE));
  if (h.key.size() != 0 && h.key.size() != 32) throw std::invalid_argument("transfer key out of range");
  if (h.sender.size() > MAX_SENDER_KEY || h.certificate.size() > MAX_CERTIFICATE || h.sender.empty() != h.certificate.empty())
    throw std::invalid_argument("sender key or certificate out of range");
  const auto field = [](const Bytes &b) { return b.empty() ? std::string("-") : hex(b.data(), b.size()); };
  const std::string line = std::string(isType(h.mime) && h.mime.size() <= 80 ? h.mime : "application/octet-stream") + ' ' + percentEncode(name) + ' ' +
                           std::to_string(h.segments) + ' ' + std::to_string(h.width) + ' ' + std::to_string(h.height) + ' ' +
                           (h.levels.empty() ? "-" : h.levels) + ' ' + field(h.sender) + ' ' + field(h.key) + ' ' + field(h.certificate) + ' ' + wave + '\n';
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
  h.segments = headerNumber(line, p);
  h.width = headerNumber(line, p);
  h.height = headerNumber(line, p);
  const size_t end = line.find(' ', p);
  if (end == std::string::npos) throw malformed();
  const std::string levels = line.substr(p, end - p);
  if (levels != "-") {
    if (!isLevels(levels)) throw malformed();
    h.levels = levels;
  }
  p = end + 1;
  // The sender's key, the transfer's key and the certificate: hexadecimal, or "-" for none.
  const auto field = [&](size_t most, size_t exactly) {
    const size_t stop = line.find(' ', p);
    if (stop == std::string::npos) throw malformed();
    const std::string t = line.substr(p, stop - p);
    p = stop + 1;
    if (t == "-") return Bytes();
    if (t.empty() || t.size() % 2 || t.size() > 2 * most || (exactly && t.size() != 2 * exactly) || t.find_first_not_of("0123456789ABCDEF") != std::string::npos) throw malformed();
    Bytes b;
    for (size_t i = 0; i < t.size(); i += 2) b.push_back(uint8_t(std::stoi(t.substr(i, 2), nullptr, 16)));
    return b;
  };
  h.sender = field(MAX_SENDER_KEY, 0);
  h.key = field(32, 32);
  h.certificate = field(MAX_CERTIFICATE, 0);
  if (h.sender.empty() != h.certificate.empty()) throw malformed();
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
  const auto nonce = hmacSha256(iv.data(), iv.size(), seen.data(), seen.size());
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

Bytes hush(const Key &key, uint32_t minute, const Bytes &nonce, size_t n) {
  if (n > MAX_HUSH) throw std::runtime_error("too long a stream");
  if (nonce.size() > MAX_HUSH_NONCE) throw std::runtime_error("too long a nonce");
  auto stream = derive(key, "steganoscope greeting");
  Bytes message(4 + 1 + nonce.size() + 4), out;
  out.reserve(n + 32);
  for (int i = 0; i < 4; i++) message[i] = uint8_t(minute >> (24 - 8 * i));
  message[4] = uint8_t(nonce.size());
  std::copy(nonce.begin(), nonce.end(), message.begin() + 5);
  for (uint32_t block = 0; out.size() < n; block++) {
    for (int i = 0; i < 4; i++) message[5 + nonce.size() + i] = uint8_t(block >> (24 - 8 * i));
    const auto h = hmacSha256(stream.data(), stream.size(), message.data(), message.size());
    out.insert(out.end(), h.begin(), h.end());
  }
  crypto_wipe(stream.data(), stream.size());
  out.resize(n);
  return out;
}

TransferSecret transferSecretOf(const std::array<uint8_t, 32> &seed) {
  TransferSecret secret;
  TransferKey key;
  auto copy = seed;  // the call wipes its seed
  crypto_eddsa_key_pair(secret.data(), key.data(), copy.data());
  return secret;
}

TransferKey transferKeyOf(const std::array<uint8_t, 32> &seed) {
  TransferSecret secret = transferSecretOf(seed);
  TransferKey key;
  std::copy(secret.begin() + 32, secret.end(), key.begin());
  crypto_wipe(secret.data(), secret.size());
  return key;
}

Bytes certificateMessage(const TransferId &transfer, const TransferKey &key) {
  constexpr std::string_view label = "steganoscope certificate";
  Bytes out(label.begin(), label.end());
  out.insert(out.end(), transfer.begin(), transfer.end());
  out.insert(out.end(), key.begin(), key.end());
  return out;
}

namespace {
// What a unit's signature covers: the unit as sent (with its flag), tied to its transfer and position.
Bytes signed_(const TransferId &transfer, uint32_t unit, const uint8_t *body, size_t len) {
  constexpr std::string_view label = "steganoscope unit";
  Bytes out(label.begin(), label.end());
  out.insert(out.end(), transfer.begin(), transfer.end());
  for (int i = 3; i >= 0; i--) out.push_back(uint8_t(unit >> (8 * i)));
  out.insert(out.end(), body, body + len);
  return out;
}
}  // namespace

Bytes signUnit(const TransferSecret &secret, const TransferId &transfer, uint32_t unit, const Bytes &sealed) {
  if (sealed.empty() || (sealed[0] & UNIT_SIGNED)) throw std::invalid_argument("not a unit to sign");
  Bytes out = sealed;
  out[0] |= UNIT_SIGNED;
  const Bytes message = signed_(transfer, unit, out.data(), out.size());
  uint8_t signature[SIGNATURE];
  crypto_eddsa_sign(signature, secret.data(), message.data(), message.size());
  out.insert(out.end(), signature, signature + SIGNATURE);
  return out;
}

bool isSigned(const Bytes &unit) { return !unit.empty() && (unit[0] & UNIT_SIGNED); }

Bytes withoutSignature(const Bytes &c) {
  if (c.size() <= SIGNATURE || !(c[0] & UNIT_SIGNED)) throw malformed();
  Bytes out(c.begin(), c.end() - long(SIGNATURE));
  out[0] &= uint8_t(~UNIT_SIGNED);
  return out;
}

Bytes checkUnit(const TransferKey &key, const TransferId &transfer, uint32_t unit, const Bytes &c) {
  Bytes out = withoutSignature(c);
  const size_t body = c.size() - SIGNATURE;
  const Bytes message = signed_(transfer, unit, c.data(), body);
  if (crypto_eddsa_check(c.data() + body, key.data(), message.data(), message.size())) throw std::runtime_error("not signed by this transfer's key");
  return out;
}

}  // namespace steganoscope
