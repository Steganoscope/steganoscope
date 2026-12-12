// Checks the C++ core against the vector files (test/vectors/, and the vectors of spec/steganoscope.yaml
// as test/native.test.mjs writes them) and against what it must refuse, and times a transfer of several MiB.
// primitives.txt and sealing.txt are fixed answers that do not depend on this core, and hold what the
// transfer is built from: the masks, SHA-256 and XChaCha20-Poly1305 under HMAC-derived keys. The
// vectors of the units and the transfer stop the format changing unnoticed; they do not show it agrees
// with anything else.
// Usage: test <vectors file>...
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <random>
#include <set>
#include <sstream>

#include "chirp.hpp"
#include "containers.hpp"
#include "monocypher.h"
#include "qr.hpp"
#include "steganoscope.hpp"
#include "stream.hpp"

using namespace steganoscope;

static int failures = 0;
#define CHECK(cond, what) do { if (!(cond)) { failures++; std::fprintf(stderr, "FAIL %s\n", std::string(what).c_str()); } } while (0)

static Bytes unhex(const std::string &s) {
  Bytes out;
  if (s == "-") return out;
  for (size_t i = 0; i + 1 < s.size(); i += 2) out.push_back(uint8_t(std::stoi(s.substr(i, 2), nullptr, 16)));
  return out;
}

static int checked = 0;

// A field of a vector line: hex, or "-" for nothing.
static Bytes field(std::istringstream &ls) {
  std::string s;
  ls >> s;
  return unhex(s);
}
static std::string text(std::istringstream &ls) {
  const Bytes b = field(ls);
  return std::string(b.begin(), b.end());
}
static Key keyOf(const Bytes &b) {
  Key k{};
  std::copy_n(b.begin(), std::min(b.size(), k.size()), k.begin());
  return k;
}
// The message of the error `f` throws, or "".
template <class F>
static std::string error(F f) {
  try {
    f();
  } catch (const std::exception &e) {
    return e.what();
  }
  return "";
}

// XChaCha20-Poly1305 as the units use it: `plain` under `enc`, `nonce` and `ad`, and back.
static void aead(const Bytes &enc, const Bytes &nonce, const Bytes &ad, const Bytes &plain, const Bytes &sealed, const std::string &what) {
  Bytes out(plain.size() + 16);
  crypto_aead_lock(out.data(), out.data() + plain.size(), enc.data(), nonce.data(), ad.data(), ad.size(), plain.data(), plain.size());
  CHECK(out == sealed, what + ": sealing");
  Bytes back(plain.size());
  CHECK(sealed.size() == plain.size() + 16 &&
            crypto_aead_unlock(back.data(), sealed.data() + plain.size(), enc.data(), nonce.data(), ad.data(), ad.size(), sealed.data(), plain.size()) == 0 &&
            back == plain,
        what + ": opening");
}

// A transfer from the spec: what a sender is given, and the codes it shows.
struct Case {
  std::string name;
  std::optional<Key> key;
  TransferId id{};
  uint32_t density = 0;
  bool sent = false;  // a sender must show exactly these codes, and not only a receiver follow them
  Header header;
  std::optional<Signing> signing;
  std::vector<Bytes> segments;
  std::vector<std::string> codes;
};

static void runCase(const Case &c) {
  if (c.name.empty()) return;
  Sender tx(c.id, c.header, c.segments, c.key ? &*c.key : nullptr, REPAIR, {}, c.signing ? &*c.signing : nullptr);
  for (size_t i = 0; c.sent && i < c.codes.size(); i++) CHECK(tx.next(c.density) == c.codes[i], "transfer " + c.name + ": code " + std::to_string(i));
  StreamReceiver rx({Key{}, c.key.value_or(Key{})});
  Header got;
  std::map<uint32_t, Bytes> parts;
  for (const std::string &code : c.codes) {
    const Arrived a = rx.push(code, 0);
    if (a.status != Arrived::Opened) continue;
    if (a.header) got = *a.header;
    else parts[a.unit] = a.data;
  }
  const bool whole = c.segments.size() == 1 && got.segments == 0;
  CHECK(rx.complete() && got.name == c.header.name && got.mime == c.header.mime, "transfer " + c.name + ": opens");
  {
    const TransferKey k = c.signing ? transferKeyOf(c.signing->seed) : TransferKey{};
    const Bytes want = c.signing ? Bytes(k.begin(), k.end()) : Bytes{};
    CHECK(got.sender == (c.signing ? c.signing->sender : Bytes{}) && got.certificate == (c.signing ? c.signing->certificate : Bytes{}) && got.key == want,
          "transfer " + c.name + ": names its sender");
  }
  CHECK(whole ? got.content == c.segments[0] : parts.size() == c.segments.size(), "transfer " + c.name + ": has everything");
  for (size_t i = 0; !whole && i < c.segments.size(); i++) CHECK(parts[uint32_t(i + 1)] == c.segments[i], "transfer " + c.name + ": segment " + std::to_string(i + 1));
  checked++;
}

static void runFile(const char *path) {
  std::ifstream in(path);
  CHECK(in.good(), std::string("no vectors file ") + path);
  std::string line;
  Case current;
  while (std::getline(in, line)) {
    std::istringstream ls(line);
    std::string kind;
    ls >> kind;
    const std::string rest = line.size() > kind.size() ? line.substr(kind.size() + 1) : "";
    if (kind == "mask" || kind == "systematic") {  // seed, n, bits
      uint32_t seed, n; std::string bits;
      ls >> seed >> n >> bits;
      const auto m = kind == "mask" ? mask(seed, n) : systematicMask(seed, n);
      std::string got;
      for (uint32_t j = 0; j < n; j++) got += char('0' + ((m[j / 64] >> (j % 64)) & 1));
      CHECK(got == bits, kind + " " + std::to_string(seed));
    } else if (kind == "sha256") {
      std::string a, b;
      ls >> a >> b;
      const Bytes in = unhex(a);
      CHECK(hex(sha256(in.data(), in.size()).data(), 32) == b, "sha256 of " + std::to_string(in.size()) + " bytes");
    } else if (kind == "base45") {
      std::string a, b;
      ls >> a;
      std::getline(ls >> std::ws, b);
      const Bytes raw = unhex(a);
      CHECK(b45encode(raw.data(), raw.size()) == b, "base45 encode " + b);
      CHECK(b45decode(b) == raw, "base45 decode " + b);
    } else if (kind == "seal") {
      // The sealing: key, inner, then 0x06 || key id (8) || nonce (24) || cipher || mac. The key id is only
      // part of what is authenticated here.
      checked++;
      const Key key = keyOf(field(ls));
      const Bytes inner = field(ls), sealed = field(ls);
      const Bytes ad(sealed.begin(), sealed.begin() + 9), nonce(sealed.begin() + 9, sealed.begin() + 33), rest(sealed.begin() + 33, sealed.end());
      const auto enc = hmacSha256(key.data(), 32, reinterpret_cast<const uint8_t *>("steganoscope enc"), 16);
      const auto iv = hmacSha256(key.data(), 32, reinterpret_cast<const uint8_t *>("steganoscope iv"), 15);
      const auto n = hmacSha256(iv.data(), 32, inner.data(), inner.size());
      const std::string what = "sealing " + std::to_string(inner.size()) + " bytes";
      CHECK(Bytes(n.begin(), n.begin() + 24) == nonce, what + ": the nonce");
      aead(Bytes(enc.begin(), enc.end()), nonce, ad, inner, rest, what);
    } else if (kind == "aead") {  // key, enc-key, nonce, ad, plain, sealed
      checked++;
      const Key key = keyOf(field(ls));
      const Bytes enc = field(ls), nonce = field(ls), ad = field(ls), plain = field(ls), sealed = field(ls);
      const auto derived = hmacSha256(key.data(), 32, reinterpret_cast<const uint8_t *>("steganoscope enc"), 16);
      CHECK(Bytes(derived.begin(), derived.end()) == enc, "aead: the key derived");
      aead(enc, nonce, ad, plain, sealed, "aead");
    } else if (kind == "header") {  // packed, name, mime, segments, width, height, levels ("-" for none), sender, key, certificate, wave, content
      checked++;
      Header h;
      const Bytes packed = field(ls);
      h.name = text(ls), h.mime = text(ls);
      ls >> h.segments >> h.width >> h.height >> h.levels;
      if (h.levels == "-") h.levels.clear();
      h.sender = field(ls), h.key = field(ls), h.certificate = field(ls);
      h.wave = field(ls), h.content = field(ls);
      CHECK(packHeader(h) == packed, "header " + h.name + ": packing");
      const Header o = openHeader(packed);
      CHECK(o.name == h.name && o.mime == h.mime && o.segments == h.segments && o.width == h.width && o.height == h.height && o.levels == h.levels &&
                o.sender == h.sender && o.key == h.key && o.certificate == h.certificate && o.wave == h.wave && o.content == h.content,
            "header " + h.name + ": opening");
    } else if (kind == "unit") {  // key or -, transfer, position, plain, sealed
      checked++;
      const Bytes k = field(ls), t = field(ls);
      uint32_t position;
      ls >> position;
      const Bytes plain = field(ls), sealed = field(ls);
      TransferId id{};
      std::copy_n(t.begin(), 8, id.begin());
      const Key key = keyOf(k);
      CHECK(sealUnit(k.empty() ? nullptr : &key, id, position, plain) == sealed, "unit " + std::to_string(position) + ": sealing");
      CHECK(openUnit(sealed, {Key{}, key}, id, position) == plain, "unit " + std::to_string(position) + ": opening");
    } else if (kind == "hush") {  // key, minute, nonce, n, the first bytes of the stream
      checked++;
      const Key key = keyOf(field(ls));
      uint32_t minute; size_t n;
      ls >> minute;
      const Bytes nonce = field(ls);
      ls >> n;
      const Bytes expect = field(ls), got = hush(key, minute, nonce, n);
      CHECK(got.size() == n && std::equal(expect.begin(), expect.end(), got.begin()), "hush of minute " + std::to_string(minute));
    } else if (kind == "signed") {  // seed, transfer, position, sealed unit, signed unit
      checked++;
      const Bytes sd = field(ls), t = field(ls);
      uint32_t position;
      ls >> position;
      const Bytes sealed = field(ls), expect = field(ls);
      std::array<uint8_t, 32> seed;
      std::copy_n(sd.begin(), 32, seed.begin());
      TransferId id{};
      std::copy_n(t.begin(), 8, id.begin());
      const Bytes got = signUnit(transferSecretOf(seed), id, position, sealed);
      CHECK(got == expect, "signed unit " + std::to_string(position) + ": signing");
      const TransferKey k = transferKeyOf(seed);
      CHECK(checkUnit(k, id, position, expect) == sealed, "signed unit " + std::to_string(position) + ": checking");
    } else if (kind == "transfer") {  // name, key or -, transfer, density, then the header as for `header` up to wave, then seed, sender, certificate
      runCase(current);
      current = Case();
      std::string name;
      ls >> name;
      const Bytes k = field(ls), t = field(ls);
      current.name = name;
      if (!k.empty()) current.key = keyOf(k);
      std::copy_n(t.begin(), 8, current.id.begin());
      ls >> current.density >> current.sent;
      current.header.name = text(ls), current.header.mime = text(ls);
      ls >> current.header.width >> current.header.height >> current.header.levels;
      if (current.header.levels == "-") current.header.levels.clear();
      current.header.wave = field(ls);
      const Bytes seed = field(ls);  // the per-transfer seed, the sender and its certificate; "-" for a transfer that is not signed
      Signing sg;
      sg.sender = field(ls), sg.certificate = field(ls);
      if (!seed.empty()) {
        std::copy_n(seed.begin(), 32, sg.seed.begin());
        current.signing = sg;
      }
    } else if (kind == "segment") {
      current.segments.push_back(unhex(rest));
    } else if (kind == "code") {
      current.codes.push_back(rest);
    }
  }
  runCase(current);
}

static Bytes noise(size_t n, uint32_t seed) {
  std::mt19937 g(seed);
  Bytes c(n);
  for (auto &x : c) x = uint8_t(g());
  return c;
}

// What opening a unit or a header must refuse.
static void adverseUnits() {
  const Key key = keyOf(noise(32, 11)), other = keyOf(noise(32, 12));
  const TransferId id{1, 2, 3, 4, 5, 6, 7, 8};
  const std::string name = "plan.txt", words = "meet at the stadium at 6";
  const Bytes header = packHeader(Header{name, "text/plain", 0, 0, 0, Bytes(words.begin(), words.end())});
  const Bytes sealed = sealUnit(&key, id, 0, header);
  CHECK(std::search(sealed.begin(), sealed.end(), name.begin(), name.end()) == sealed.end(), "sealed: the name does not show");
  CHECK(std::search(sealed.begin(), sealed.end(), words.begin(), words.end()) == sealed.end(), "sealed: the content does not show");
  CHECK(openUnit(sealed, {other, key}, id, 0) == header, "sealed: any of the keys opens");
  CHECK(sealUnit(&key, id, 0, header) == sealed && sealUnit(&key, id, 1, header) != sealed, "sealed: the same bytes, unless moved");
  CHECK(!error([&] { openUnit(sealed, {other}, id, 0); }).empty() && !error([&] { openUnit(sealed, {}, id, 0); }).empty(), "sealed: no key, refused");
  for (size_t i = 0; i < sealed.size(); i++) {
    Bytes bad = sealed;
    bad[i] ^= 1;
    CHECK(!error([&] { openUnit(bad, {key}, id, 0); }).empty(), "sealed: changed byte " + std::to_string(i) + " accepted");
  }
  for (size_t n = 0; n < 41; n++)
    CHECK(!error([&] { openUnit(Bytes(sealed.begin(), sealed.begin() + long(n)), {key}, id, 0); }).empty(), "sealed: cut to " + std::to_string(n));
  const Bytes open = sealUnit(nullptr, id, 0, header);
  CHECK(std::search(open.begin(), open.end(), name.begin(), name.end()) != open.end(), "plain: nothing is hidden");
  for (size_t i = 0; i < open.size(); i++) {
    Bytes bad = open;
    bad[i] ^= 1;
    CHECK(!error([&] { openUnit(bad, {}, id, 0); }).empty(), "plain: changed byte " + std::to_string(i) + " accepted");
  }
  for (const std::string name : {"%", "%4", "%ZZ", "%FF", "%C0%AF"}) {
    const std::string line = "text/plain " + name + " 0 0 0 0 - - - -\n";
    CHECK(error([&] { openHeader(Bytes(line.begin(), line.end())); }) == "malformed container", "header: accepted the name " + name);
  }
  for (const std::string &rest : std::vector<std::string>{" 0 0 0 0 - - - -", "x 0 0 0 0 - - - -", "1 0 0 -", "12345678 0 0 0 0 - - - -", "0 0 0 0 - - - A", "0 0 0 0 - - - 0G", "0 0 0 0 - - - " + std::string(130, 'A'), "0 0 0 0 - - - -x"}) {
    const std::string line = "text/plain n " + rest + "\n";
    CHECK(!error([&] { openHeader(Bytes(line.begin(), line.end())); }).empty(), "header: accepted " + rest);
  }
  // What `levels` may hold: letters, digits, colons, commas and dots, at most 200 of them; "-" says there are none.
  for (const std::string &levels : std::vector<std::string>{"a/b", "a#b", std::string(201, '1'), "a\"b", "1;2"}) {
    const std::string line = "image/webp n 3 0 0 " + levels + " - - - -\n";
    CHECK(error([&] { openHeader(Bytes(line.begin(), line.end())); }) == "malformed container", "header: accepted the levels " + levels.substr(0, 20));
    Header h{"n", "image/webp", 3};
    h.levels = levels;
    CHECK(!error([&] { packHeader(h); }).empty(), "header: packed the levels " + levels.substr(0, 20));
  }
  {
    Header h{"p.webp", "image/webp", 3, 640, 480, Bytes{1, 2, 3}};
    h.levels = "320x240x160,640x480x240.5:a";
    const Header o = openHeader(packHeader(h));
    CHECK(o.levels == h.levels && o.segments == 3 && o.content == h.content, "header: levels come through");
    h.levels = std::string(200, '1');
    CHECK(openHeader(packHeader(h)).levels == h.levels, "header: 200 characters of levels are allowed");
    CHECK(openHeader(packHeader(Header{"p.webp", "image/webp", 3})).levels.empty(), "header: no levels is none");
  }
  const std::string odd = "xx  0 0 0 0 - - - -\n";
  const Header o = openHeader(Bytes(odd.begin(), odd.end()));
  CHECK(o.mime == "application/octet-stream" && o.name == "file", "header: an odd type is not passed on, an empty name is called file");
  CHECK(!error([] { openHeader(Bytes{'a', ' ', 'b', '\n'}); }).empty() && !error([] { openHeader(noise(40, 3)); }).empty(), "header: nonsense refused");
  CHECK(openHeader(packHeader(Header{std::string(59, 'x') + "\xc3\xa9", "image/png"})).name == std::string(59, 'x'), "header: long names are cut between characters");
}

// The codes drawn for the transfer.
static void adverseQr() {
  Sender tx(TransferId{1}, Header{"a.bin", "application/octet-stream"}, {noise(60000, 5)}, nullptr);
  const std::string one = tx.next(700), two = tx.next(700);
  const Bytes q = qrPixels(one);
  size_t side = 0;
  while (side * side < q.size()) side++;
  CHECK(side * side == q.size() && (side - 8 - 21) % 4 == 0, "QR: a square of a QR version");
  bool quiet = true;
  for (size_t y = 0; y < side; y++)
    for (size_t x = 0; x < side; x++)
      if (x < 4 || y < 4 || x >= side - 4 || y >= side - 4) quiet = quiet && q[y * side + x] == 255;
  CHECK(quiet, "QR: quiet zone");
  for (size_t i = 0; i < 7; i++) CHECK(q[4 * side + 4 + i] == 0 && q[(4 + i) * side + 4] == 0, "QR: finder pattern");
  CHECK(qrPixels(one) == q && qrPixels(two) != q, "QR: follows the text");
  CHECK(!error([] { qrPixels(std::string(5000, 'A')); }).empty(), "QR: too long a text is refused");
}

// How dense a code may be: what the largest code can hold, whatever the numbers in its start are.
static void densest() {
  // The longest start a code can have: the largest unit number, unit length and seed.
  const std::string start = std::string(STREAM) + "/" + std::string(16, 'A') + "/65535/65536/4294967295/";
  const auto code = [&](uint32_t bytes) {
    const Bytes data(bytes, 0xFF);
    return start + b45encode(data.data(), data.size());
  };
  CHECK(error([&] { qrPixels(code(MAX_B)); }).empty(), "QR: a code at the densest fits, with the longest start");
  CHECK(!error([&] { qrPixels(code(MAX_B + 1)); }).empty(), "QR: one byte more does not fit, so the limit is exact");
  // Every density has a grid that holds its longest code, so that the codes of a transfer keep one size.
  bool held = true;
  for (uint32_t density = 100; density <= MAX_B; density += 37) {
    const Bytes q = qrPixels(code(density), qrVersionFor(density));
    held = held && q.size() == qrPixels(std::string(STREAM) + "/", qrVersionFor(density)).size();
  }
  CHECK(held, "QR: the grid of a density holds its longest code");
}

// Base45 and the decoder on their own.
static void adverse() {
  CHECK(b45decode("GGW") == std::nullopt && b45decode("a") == std::nullopt, "base45: bad input refused");
  for (size_t n = 0; n < 12; n++) {
    const Bytes x = noise(n, uint32_t(n));
    CHECK(b45decode(b45encode(x.data(), x.size())) == x, "base45 round trip of " + std::to_string(n));
  }
  CHECK(systematicMask(2, 5) == std::vector<uint64_t>{4} && systematicMask(0, 1) == std::vector<uint64_t>{1}, "the first k symbols are the blocks");
  for (uint32_t seed = 0; seed < 5000; seed++)
    for (const uint32_t n : {1u, 2u, 33u}) {
      const auto m = systematicMask(seed, n);
      CHECK(std::any_of(m.begin(), m.end(), [](uint64_t w) { return w != 0; }), "no symbol is empty");
    }
  for (uint32_t n : {8u, 40u, 150u}) {  // about n + 2 symbols are needed, once the blocks themselves are past
    std::mt19937 g(n);
    const int trials = 200;
    double total = 0;
    for (int t = 0; t < trials; t++) {
      Decoder d(n, n * 16);
      uint32_t s = n + g() % 1000000, used = 1;
      while (!d.add(s++, Bytes(16, 0))) used++;
      total += used;
    }
    CHECK(total / trials < n + 3, "decoding overhead at n=" + std::to_string(n));
  }
}

// Every code of a transfer is drawn in the same grid, the header's too, and a receiver is none the worse for it.
static void sameGrid() {
  const TransferId id{9, 8, 7, 6, 5, 4, 3, 2};
  const Key key = keyOf(Bytes(32, 0x42));
  std::vector<Bytes> segments;
  for (uint32_t i = 0; i < 6; i++) segments.push_back(noise(i == 5 ? 3100 : 52000 - 1700 * i, 40 + i));
  for (uint32_t density : {250u, 400u, 550u, 700u, 1500u, 2500u, MAX_B}) {
    // A header with a long name and a waveform: the longest one the app makes.
    Header h{std::string(60, 'n') + ".webp", "image/webp", 0, 1600, 1200};
    h.levels = std::string(100, '7');
    h.wave = Bytes(64, 0x55);
    Sender tx(id, h, segments, &key);
    StreamReceiver rx({key});
    size_t side = 0;
    int headers = 0, codes = 0;
    size_t longest = 0, shortestHeader = SIZE_MAX;
    bool same = true;
    for (; codes < 12000 && (!rx.complete() || codes < 200); codes++) {
      const std::string code = tx.next(density);
      if (code.compare(9 + 1 + 16 + 1, 2, "0/") == 0) headers++, shortestHeader = std::min(shortestHeader, code.size());
      else longest = std::max(longest, code.size());
      const size_t got = qrPixels(code, qrVersionFor(density)).size();
      side = side ? side : got, same = same && got == side;
      rx.push(code, codes * 66.0);
    }
    CHECK(same, "grid: every code has the same grid at density " + std::to_string(density));
    CHECK(headers >= 8, "grid: header codes came round at density " + std::to_string(density));
    CHECK(shortestHeader * 100 >= longest * 85, "grid: header codes carry nearly as much as the others at density " + std::to_string(density));
    CHECK(rx.complete(), "grid: the filled header codes do no harm at density " + std::to_string(density));
  }
}

// A unit shorter than a code does not fill its spare codes: they carry what opens it, and no more.
static void smallPieces() {
  std::vector<Bytes> segments;
  for (uint32_t i = 0; i < 6; i++) segments.push_back(noise(240, 50 + i));
  Sender tx(TransferId{9}, Header{"lines.txt", "text/plain"}, segments, nullptr);
  StreamReceiver rx({});
  size_t largest = 0, spare = 0;
  uint32_t codes = 0;
  while (!rx.complete() && codes < 5000) {
    const std::string code = tx.next(MAX_B);
    const bool lost = codes % 3 == 1;  // a third of the codes are missed
    codes++;
    std::vector<std::string> f;
    for (size_t at = 0, to; at <= code.size(); at = to + 1) {
      to = f.size() < 5 ? code.find('/', at) : std::string::npos;
      if (to == std::string::npos) to = code.size();
      f.push_back(code.substr(at, to - at));
      if (to == code.size()) break;
    }
    if (f.size() == 6 && f[2] != "0") {  // a unit of the segments
      const uint32_t len = uint32_t(std::stoul(f[3])), k = (len + SYMBOL - 1) / SYMBOL, b = (len + k - 1) / k;
      const size_t bytes = f[5].size() / 3 * 2 + (f[5].size() % 3 ? 1 : 0);
      largest = std::max(largest, bytes / b - k);
      spare++;
    }
    if (!lost) rx.push(code, codes * 66.0);
  }
  CHECK(rx.complete(), "small pieces: all arrive, with a third of the codes missed");
  CHECK(spare > 0 && largest <= SPARE_EXTRA, "small pieces: no code carries more than SPARE_EXTRA symbols beyond what opens its unit");
}

// The streaming transfer (stream.hpp).
// The spare can be changed while a transfer is sent, as the sliders that set the speed and the size of a code move.
static void retune() {
  std::mt19937 gen(5);
  std::vector<Bytes> parts;
  for (int i = 0; i < 12; i++) {
    Bytes b(4300);
    for (auto &x : b) x = uint8_t(gen());
    parts.push_back(b);
  }
  const Header header{"voice.aac", "audio/aac"};
  Sender a(TransferId{3}, header, parts, nullptr, 25), b(TransferId{3}, header, parts, nullptr, 80);
  b.setRepair(25);
  bool same = true;
  for (int i = 0; i < 300; i++) same = same && a.next(840) == b.next(840);
  CHECK(same, "a spare set after the start is the same as one set at the start");
  // On a clean channel a smaller spare has the whole sound in sooner, and a change on the way still gives a stream that completes.
  const auto codesToComplete = [&](uint32_t from, uint32_t to, int when) {
    Sender tx(TransferId{4}, header, parts, nullptr, from);
    StreamReceiver rx({});
    int n = 0;
    while (!rx.complete() && n < 5000) {
      if (n == when) tx.setRepair(to);
      rx.push(tx.next(840), n * 125.0);
      n++;
    }
    return rx.complete() ? n : -1;
  };
  const int high = codesToComplete(80, 80, -1), low = codesToComplete(25, 25, -1);
  CHECK(high > 0 && low > 0 && low < high, "less spare completes sooner on a clean channel");
  CHECK(codesToComplete(80, 25, 40) > 0 && codesToComplete(25, 80, 40) > 0, "a change on the way still completes");
}

// What a sender refuses: a segment larger than a unit may be, and more segments than a transfer may have. The size of the
// whole is not bounded, only these.
static void senderBounds() {
  auto refused = [](std::vector<Bytes> parts) {
    try {
      Sender tx(TransferId{9}, Header{"x", "application/octet-stream"}, parts, nullptr);
    } catch (const std::invalid_argument &) {
      return true;
    }
    return false;
  };
  // The limit is on the sealed unit, which is a little larger than the segment it holds.
  CHECK(!refused({Bytes(MAX_UNIT - 64)}), "a segment that fits a unit is accepted");
  CHECK(refused({Bytes(MAX_UNIT)}), "a segment that no longer fits a unit once sealed is refused");
  CHECK(refused({Bytes(MAX_UNIT + 1)}), "a segment larger than a unit is refused");
  CHECK(!refused(std::vector<Bytes>(MAX_SEGMENTS, Bytes(1))), "the most segments are accepted");
  CHECK(refused(std::vector<Bytes>(MAX_SEGMENTS + 1, Bytes(1))), "more segments than allowed are refused");
}

static void streaming() {
  const Key key = keyOf(Bytes(32, 0x42)), other = keyOf(Bytes(32, 0x24));
  const TransferId id{1, 2, 3, 4, 5, 6, 7, 8};
  // What arrived of one broadcast.
  struct Got {
    Header header;
    std::map<uint32_t, Bytes> segments;
    int codes = 0, failed = 0;
  };
  // Feeds codes to a receiver until it has everything; `lost` says which codes the camera misses.
  const auto run = [](Sender &tx, StreamReceiver &rx, uint32_t density, auto lost) {
    Got got;
    while (!rx.complete() && got.codes < 20000) {
      const std::string code = tx.next(density);
      if (lost(got.codes++)) continue;
      const Arrived a = rx.push(code, got.codes * 66.0);
      if (a.status == Arrived::Failed) got.failed++;
      if (a.status != Arrived::Opened) continue;
      if (a.header) got.header = *a.header;
      else got.segments[a.unit] = a.data;
    }
    return got;
  };
  const auto none = [](int) { return false; };

  // Short content: one code, held still, with or without a key.
  for (const Key *k : {&key, static_cast<const Key *>(nullptr)}) {
    const Bytes text = noise(15, 1);
    Sender tx(id, Header{"message.txt", "text/plain"}, {text}, k);
    CHECK(tx.still(700) && tx.next(700) == tx.next(700), "stream: short content is one still code");
    StreamReceiver rx({key});
    const Got got = run(tx, rx, 700, none);
    CHECK(got.codes == 1 && got.header.content == text && got.header.name == "message.txt" && got.header.segments == 0, "stream: and one code delivers it");
  }
  {  // A little over one code: two of equal size.
    const Bytes text = noise(750, 2);
    Sender tx(id, Header{"a.txt", "text/plain"}, {text}, &key);
    CHECK(!tx.still(700), "stream: more than a code is not still");
    const std::string a = tx.next(700), b = tx.next(700);
    CHECK(a.size() == b.size() && a.size() < 700 * 3 / 2, "stream: two equal codes, neither full");
    StreamReceiver rx({key});
    rx.push(a, 0);
    const Arrived done = rx.push(b, 66);
    CHECK(done.status == Arrived::Opened && done.header && done.header->content == text && rx.complete(), "stream: both are needed and enough");
  }

  std::vector<Bytes> segments;
  for (uint32_t i = 0; i < 12; i++) segments.push_back(noise(i == 11 ? 1000 : 8192, 10 + i));
  const Header picture{"photo.webp", "image/webp", 0, 1600, 1200};
  const auto intact = [&](const Got &got) {
    bool ok = got.header.segments == 12 && got.header.width == 1600 && got.header.height == 1200 && got.header.levels.empty() && got.segments.size() == 12;
    for (uint32_t i = 0; ok && i < 12; i++) ok = got.segments.at(i + 1) == segments[i];
    return ok;
  };
  const double ideal = (11 * 8192 + 1000) / 700.0;
  {
    Sender tx(id, picture, segments, &key);
    StreamReceiver rx({other, key});
    const Got got = run(tx, rx, 700, none);
    CHECK(intact(got) && !got.failed, "stream: segments arrive intact, under an older key too");
    CHECK(got.codes < ideal * 1.55, "stream: no loss costs little over the content");
  }
  for (uint32_t loss : {10u, 40u}) {
    Sender tx(id, picture, segments, &key);
    StreamReceiver rx({key});
    std::mt19937 g(loss);
    const Got got = run(tx, rx, 700, [&](int) { return g() % 100 < loss; });
    CHECK(intact(got) && got.codes < ideal * 5, "stream: arrives despite loss");
  }
  {  // With room for only two unfinished segments, loss slows the transfer but cannot stall it.
    Sender tx(id, picture, segments, &key);
    StreamReceiver rx({key}, 17000);
    std::mt19937 g(5);
    CHECK(intact(run(tx, rx, 700, [&](int) { return g() % 100 < 30; })), "stream: arrives with little room");
  }
  {  // Joining late: the segment being sent comes first.
    Sender tx(id, picture, segments, &key);
    for (int i = 0; i < 250; i++) tx.next(700);  // past the first group of segments
    StreamReceiver rx({key});
    uint32_t first = 0;
    for (int i = 0; i < 300 && !first; i++) {  // a group's segments finish together, towards its end
      const Arrived a = rx.push(tx.next(700), i * 66.0);
      if (a.status == Arrived::Opened && !a.header) first = a.unit;
    }
    CHECK(first > 1, "stream: a late joiner starts where the sender is");
    const Got got = run(tx, rx, 700, none);
    CHECK(rx.complete() && got.segments.count(1), "stream: and gets the beginning afterwards");
  }
  {  // Sound arrives piece by piece, in order, so that it can be played while it comes.
    std::vector<Bytes> pieces;
    for (uint32_t i = 0; i < 12; i++) pieces.push_back(noise(8000, 40 + i));
    Sender tx(id, Header{"a.aac", "audio/aac", 0, 24000, 2000, {}, {0, 128, 255}}, pieces, &key, 80);
    StreamReceiver rx({key});
    std::map<uint32_t, int> opened;
    int codes = 0;
    while (!rx.complete() && codes < 3000) {
      const Arrived a = rx.push(tx.next(700), ++codes * 66.0);
      if (a.status == Arrived::Opened && !a.header) opened[a.unit] = codes;
    }
    bool inOrder = opened.size() == 12;
    for (uint32_t u = 2; inOrder && u <= 12; u++) inOrder = opened[u] > opened[u - 1];
    CHECK(inOrder && opened[1] < 30, "stream: sound pieces open one after the other, the first soon");
  }
  {  // The density may change at any time without losing what has arrived.
    Sender tx(id, picture, segments, &key);
    StreamReceiver rx({key});
    std::mt19937 g(9);
    uint32_t density = 700;
    Got got;
    while (!rx.complete() && got.codes < 5000) {
      if (g() % 7 == 0) density = 250 + 150 * (g() % 4);
      const Arrived a = rx.push(tx.next(density), ++got.codes * 66.0);
      if (a.status != Arrived::Opened) continue;
      if (a.header) got.header = *a.header;
      else got.segments[a.unit] = a.data;
    }
    CHECK(intact(got), "stream: density changes keep progress");
  }
  {  // What must be refused.
    Sender tx(id, picture, segments, &key);
    StreamReceiver wrong({other});
    CHECK(run(tx, wrong, 700, [](int n) { return n > 300; }).failed > 0 && !wrong.header(), "stream: a missing key opens nothing");

    const Bytes unit = sealUnit(&key, id, 3, segments[0]);
    CHECK(openUnit(unit, {key}, id, 3) == segments[0], "unit: opens where it belongs");
    CHECK(!error([&] { openUnit(unit, {key}, id, 4); }).empty(), "unit: not at another position");
    CHECK(!error([&] { openUnit(unit, {key}, TransferId{9}, 3); }).empty(), "unit: not in another transfer");
    Bytes bent = unit;
    bent.back() ^= 1;
    CHECK(!error([&] { openUnit(bent, {key}, id, 3); }).empty(), "unit: not once changed");
    const Bytes open = sealUnit(nullptr, id, 3, segments[0]);
    CHECK(openUnit(open, {}, id, 3) == segments[0] && !error([&] { openUnit(open, {}, id, 4); }).empty(), "unit: unsealed ones are tied too");
    CHECK(!error([] { openHeader(Bytes{'a', ' ', 'b', '\n'}); }).empty() && !error([] { openHeader(noise(40, 3)); }).empty(), "header: nonsense refused");
    CHECK(openHeader(packHeader(Header{std::string(59, 'x') + "\xc3\xa9", "image/png"})).name == std::string(59, 'x'), "header: long names are cut between characters");

    StreamReceiver rx({key});
    const std::string prefix = std::string(STREAM) + "/0102030405060708/";
    for (const std::string bad : {"1/65537/0/00", "65536/200/0/00", "1/1/0/00", "1/200/4294967296/00", "1/200/0/", "1/200/0/00000", "HTTPS://STEGANOSCOPE.APP"})
      CHECK(rx.push(prefix + bad, 0).status == Arrived::Ignored, "stream: bad code ignored " + bad);

    Sender one(id, picture, segments, &key), two(TransferId{9}, picture, segments, &key);
    CHECK(rx.push(one.next(700), 0).status != Arrived::Ignored, "stream: follows a transfer");
    CHECK(rx.push(two.next(700), 100).status == Arrived::Ignored, "stream: not another while it is in view");
    CHECK(rx.push(two.next(700), 100 + SWITCH_AFTER_MS).status != Arrived::Ignored, "stream: another once it is gone");
    rx.forget();
    CHECK(rx.push(one.next(700), 2000).status != Arrived::Ignored, "stream: after forgetting, any transfer is followed at once");
    Sender still(id, Header{"a.aac", "audio/aac", 0, 900, 900, {}, {0, 128, 255}}, {noise(20, 6)}, &key);
    StreamReceiver heard({key});
    const Arrived first = heard.push(still.next(700), 0), again = heard.push(still.next(700), 66);
    CHECK(first.header && first.header->wave == (Bytes{0, 128, 255}) && first.header->width == 900, "header: carries the loudness");
    CHECK(again.status == Arrived::Seen && again.id == "0102030405060708", "stream: a code seen again says so");
  }
  {  // A ladder: the header carries a small picture, and the segments come in the order the sender is given.
    std::vector<Bytes> tiles;
    for (uint32_t i = 0; i < 12; i++) tiles.push_back(noise(8192, 70 + i));
    Header ladder{"photo.webp", "image/webp", 0, 1600, 1200};
    ladder.levels = "320x240x160,1600x1200x272";
    ladder.content = noise(600, 99);  // the preview
    {  // Even a lone small segment is a segment, not the content: the content is the preview.
      Sender one(id, ladder, {noise(300, 98)}, &key);
      StreamReceiver rx({key});
      const Got got = run(one, rx, 700, none);
      CHECK(got.header.segments == 1 && got.header.content == ladder.content && got.header.levels == ladder.levels && got.segments.count(1),
            "ladder: the preview comes in the header, and a lone segment stays one");
    }
    {  // The header is kept to what one code holds.
      Header big = ladder;
      big.content = noise(3000, 97);
      CHECK(!error([&] { Sender s(id, big, tiles, &key); }).empty(), "ladder: a preview too large for one code is refused");
      big.content = noise(2000, 96);
      CHECK(error([&] { Sender s(id, big, tiles, &key); }).empty(), "ladder: a preview of 2000 bytes is not");
    }
    {  // An order that leaves a segment out, names one that is not there, or is absurdly long, is refused.
      std::vector<uint32_t> all(12), longer;
      for (uint32_t i = 0; i < 12; i++) all[i] = i;
      longer = all;
      longer.resize(12 * 8 + 1, 0);
      std::vector<uint32_t> missing(all.begin(), all.end() - 1), outside(13);  // 0 to 12: names a segment that is not there
      for (uint32_t i = 0; i < 13; i++) outside[i] = i;
      for (const auto *bad : {&missing, &outside, &longer})
        CHECK(!error([&] { Sender s(id, picture, tiles, &key, REPAIR, *bad); }).empty(), "order: refused, " + std::to_string(bad->size()) + " entries");
      longer.resize(12 * 8);
      CHECK(error([&] { Sender s(id, picture, tiles, &key, REPAIR, longer); }).empty(), "order: eight times the segments is allowed");
    }
    {  // A receiver that is missing pieces can have them sent first, and a joiner can have the start again: the segments named come next,
       // each with enough new symbols to open it from nothing, and then the loop goes on where it was.
      const auto unitOf = [](const std::string &c) {
        const size_t a = c.find('/', c.find('/') + 1), b = c.find('/', a + 1);
        return uint32_t(std::stoul(c.substr(a + 1, b - a - 1)));
      };
      Sender tx(id, picture, tiles, &key);
      for (int i = 0; i < 300; i++) tx.next(700);
      tx.prefer({7, 3, 99, 7});  // 99 is not a segment, and 7 twice is once
      std::vector<std::string> codes;
      std::vector<uint32_t> units;
      for (int i = 0; i < 40; i++) {
        codes.push_back(tx.next(700));
        if (unitOf(codes.back()) != 0) units.push_back(unitOf(codes.back()));
      }
      size_t at = 0, eights = 0, fours = 0;
      while (at < units.size() && units[at] == 8) at++, eights++;
      while (at < units.size() && units[at] == 4) at++, fours++;
      CHECK(eights >= 12 && fours >= 12, "prefer: segment 7 then segment 3 come next, " + std::to_string(eights) + " codes and " + std::to_string(fours));
      StreamReceiver rx({key});
      std::set<uint32_t> opened;
      for (size_t i = 0; i < codes.size(); i++) {
        const Arrived a = rx.push(codes[i], double(i) * 66.0);
        if (a.status == Arrived::Opened && a.unit != 0) { opened.insert(a.unit); CHECK(a.data == tiles[a.unit - 1], "prefer: what opens is the segment"); }
      }
      CHECK(opened.count(8) && opened.count(4), "prefer: a receiver with nothing opens both from what was sent first");
      std::set<uint32_t> after;
      for (int i = 0; i < 400; i++) after.insert(unitOf(tx.next(700)));
      CHECK(after.size() >= 8, "prefer: and then the loop goes on, " + std::to_string(after.size()) + " units in the next 400 codes");
      tx.prefer({});
      tx.prefer({0, 0, 0, 0, 0, 0, 0, 0, 0, 0});
      for (int i = 0; i < 80; i++) tx.next(700);
      CHECK(true, "prefer: asking for nothing, or for the same again and again, is harmless");
    }
    {  // A header with a preview is longer than a thin code: it takes a few codes, none bigger than the others, and still comes round
       // as often, so that a receiver that joins anywhere has it soon.
      Header big = ladder;
      big.content = noise(1000, 95);
      for (uint32_t density : {250u, 840u, 2830u}) {
        Sender tx(id, big, tiles, &key);
        const uint32_t per = std::max(1u, density / 100), burst = std::max(1u, (12 + 2 + per - 1) / per);
        const int version = qrVersionFor(density);
        std::vector<std::string> codes;
        size_t side = 0, headers = 0;
        bool same = true;
        for (int n = 0; n < 1800; n++) {
          codes.push_back(tx.next(density));
          const size_t got = qrPixels(codes.back(), version).size();
          side = side ? side : got, same = same && got == side;
          headers += codes.back().compare(9 + 1 + 16 + 1, 2, "0/") == 0;
        }
        CHECK(same, "ladder: the codes of the header are in the grid of the others at density " + std::to_string(density));
        CHECK(headers * 25 >= codes.size() && headers * 12 <= codes.size(), "ladder: about one code in twenty is the header at density " + std::to_string(density) + ", not " + std::to_string(headers) + " in " + std::to_string(codes.size()));
        int worst = 0;
        for (size_t from = 0; from < 400; from += 3) {
          StreamReceiver rx({key});
          size_t n = from;
          while (n < codes.size() && !rx.header()) { rx.push(codes[n], double(n) * 66.0); n++; }
          worst = std::max(worst, int(n - from));
          if (!rx.header()) { worst = 1 << 20; break; }
        }
        CHECK(worst <= int(2 * (HEADER_EVERY + 1) * burst), "ladder: joining anywhere opens the header within " + std::to_string(2 * (HEADER_EVERY + 1) * burst) + " codes at density " + std::to_string(density) + ", worst " + std::to_string(worst));
      }
    }
    {  // The tiles of a ladder land one after another, not all together at the end of a group: in each ten seconds (eighty
       // codes) of the first minute, several tiles open.
      std::vector<Bytes> segs;
      for (int i = 0; i < 4; i++) segs.push_back(noise(2500, 400 + i));
      for (int i = 0; i < 20; i++) segs.push_back(noise(2000, 410 + i));
      for (int i = 0; i < 30; i++) segs.push_back(noise(5000, 440 + i));
      Header h{"p.webp", "image/webp", 0, 1600, 1200};
      h.levels = "320x240x160,800x600x160,1600x1200x272";
      h.content = noise(900, 5);
      Sender tx(id, h, segs, nullptr);
      StreamReceiver rx({});
      std::map<uint32_t, int> at;
      for (int n = 0; n < 2000 && !rx.complete(); n++) {
        const Arrived a = rx.push(tx.next(840), n * 125.0);
        if (a.status == Arrived::Opened && !a.header && !at.count(a.unit)) at[a.unit] = n;
      }
      std::vector<int> per(6, 0);
      for (const auto &kv : at)
        if (kv.second / 80 < 6) per[size_t(kv.second / 80)]++;
      for (size_t w = 0; w < per.size(); w++)
        CHECK(per[w] >= 3, "ladder: tiles keep landing, " + std::to_string(per[w]) + " in seconds " + std::to_string(10 * w) + " to " + std::to_string(10 * w + 9));
    }
    {  // Sound with rungs is still sound: its pieces come in the short groups of sound, so the first is in hand within one.
      std::vector<Bytes> segs;
      for (int r = 0; r < 3; r++)
        for (int i = 0; i < 8; i++) segs.push_back(noise(size_t(1100) << r, 500 + r * 10 + i));
      Header h{"v.aac", "audio/aac", 0, 8192, 1024};
      h.levels = "kbps:8,16,32";
      Sender tx(id, h, segs, nullptr);
      StreamReceiver rx({});
      int first = -1;
      for (int n = 0; n < 200 && first < 0; n++) {
        const Arrived a = rx.push(tx.next(840), n * 125.0);
        if (a.status == Arrived::Opened && !a.header) first = n;
      }
      CHECK(first >= 0 && first <= int(SOUND_GROUP_CODES), "sound ladder: the first piece opens within a short group, at code " + std::to_string(first));
    }
    const auto unitOf = [](const std::string &code) {
      const size_t from = code.find('/', code.find('/') + 1) + 1;
      return uint32_t(std::stoul(code.substr(from, code.find('/', from) - from)));
    };
    {  // The plainest rung is what a listener starts from and cannot skip past, so it gets more spare than the rest: over many
       // loops its pieces are sent more codes each than those of the other rungs, whose pieces are of the same size here.
      std::vector<Bytes> segs;
      for (int r = 0; r < 3; r++)
        for (int i = 0; i < 8; i++) segs.push_back(noise(2400, 800 + r * 10 + i));
      Header h{"v.aac", "audio/aac", 0, 8192, 1024};
      h.levels = "kbps:8,16,32";
      Sender tx(id, h, segs, nullptr, 80);
      std::map<uint32_t, int> codes;
      for (int n = 0; n < 6000; n++) {
        const std::string c = tx.next(840);
        const size_t from = c.find('/', c.find('/') + 1) + 1;
        codes[uint32_t(std::stoul(c.substr(from, c.find('/', from) - from)))]++;
      }
      double low = 0, rest = 0;
      for (uint32_t u = 1; u <= 8; u++) low += codes[u] / 8.0;
      for (uint32_t u = 9; u <= 24; u++) rest += codes[u] / 16.0;
      CHECK(low >= 1.1 * rest, "sound ladder: the plainest rung gets more spare, " + std::to_string(low) + " codes a piece against " + std::to_string(rest));
      CHECK(low <= 1.4 * rest, "sound ladder: and not much more than it needs, " + std::to_string(low) + " against " + std::to_string(rest));
    }
    {  // Video plays as it arrives, like sound: its seconds come in the short groups of sound. A second is about four codes
       // and the header comes first, so the first is in hand within two groups, where in the long groups of a picture it took 20 codes.
      std::vector<Bytes> segs;
      for (int i = 0; i < 10; i++) segs.push_back(noise(3000, 900 + i));
      Header h{"c.mp4", "video/mp4", 0, 96, 72};
      h.levels = "video:96x72x6";
      Sender tx(id, h, segs, nullptr);
      StreamReceiver rx({});
      int first = -1;
      for (int n = 0; n < 200 && first < 0; n++) {
        const Arrived a = rx.push(tx.next(840), n * 125.0);
        if (a.status == Arrived::Opened && !a.header) first = n;
      }
      CHECK(first >= 0 && first <= int(2 * SOUND_GROUP_CODES), "video: the first second opens within two short groups, at code " + std::to_string(first));
    }
    {  // The plainest rung of video gets more spare, as with sound: a viewer starts from it and cannot skip past.
      std::vector<Bytes> segs;
      for (int r = 0; r < 2; r++)
        for (int i = 0; i < 8; i++) segs.push_back(noise(2400, 950 + r * 10 + i));
      Header h{"c.mp4", "video/mp4", 0, 96, 72};
      h.levels = "video:96x72x6,160x120x8";
      Sender tx(id, h, segs, nullptr, 80);
      std::map<uint32_t, int> codes;
      for (int n = 0; n < 6000; n++) {
        const std::string c = tx.next(840);
        const size_t from = c.find('/', c.find('/') + 1) + 1;
        codes[uint32_t(std::stoul(c.substr(from, c.find('/', from) - from)))]++;
      }
      double low = 0, rest = 0;
      for (uint32_t u = 1; u <= 8; u++) low += codes[u] / 8.0;
      for (uint32_t u = 9; u <= 16; u++) rest += codes[u] / 8.0;
      CHECK(low >= 1.1 * rest, "video ladder: the plainest rung gets more spare, " + std::to_string(low) + " codes a piece against " + std::to_string(rest));
      CHECK(low <= 1.4 * rest, "video ladder: and not much more than it needs, " + std::to_string(low) + " against " + std::to_string(rest));
    }
    {  // The order is followed: what is sent first is what the order starts with.
      std::vector<uint32_t> reverse(12);
      for (uint32_t i = 0; i < 12; i++) reverse[i] = 11 - i;
      Sender tx(id, picture, tiles, &key, REPAIR, reverse);
      StreamReceiver rx({key});
      uint32_t first = 0;
      for (int i = 0; i < 300 && !first; i++) {
        const Arrived a = rx.push(tx.next(700), i * 66.0);
        if (a.status == Arrived::Opened && !a.header) first = a.unit;
      }
      CHECK(first >= 5, "order: the segments named first come first (first to open: " + std::to_string(first) + ")");
      std::map<uint32_t, Bytes> got;
      for (int i = 0; i < 3000 && !rx.complete(); i++) {
        const Arrived a = rx.push(tx.next(700), (300 + i) * 66.0);
        if (a.status == Arrived::Opened && !a.header) got[a.unit] = a.data;
      }
      CHECK(rx.complete(), "order: and all of them arrive in the end");
    }
    {  // A segment named twice is sent twice in a loop: it comes round sooner, and the spare of a transfer is not shared out again.
      std::vector<uint32_t> order;
      for (uint32_t i = 0; i < 12; i++) order.push_back(i);
      for (uint32_t i = 0; i < 3; i++) order.push_back(i);
      Sender tx(id, picture, tiles, &key, REPAIR, order);
      std::map<uint32_t, int> codes;
      for (int n = 0; n < 3000; n++) codes[unitOf(tx.next(700))]++;
      const double twice = (codes[1] + codes[2] + codes[3]) / 3.0, once = (codes[4] + codes[5] + codes[6] + codes[7] + codes[8] + codes[9] + codes[10] + codes[11] + codes[12]) / 9.0;
      CHECK(twice >= 1.5 * once && twice <= 2.2 * once, "order: a segment named twice gets about twice the codes (" + std::to_string(twice) + " against " + std::to_string(once) + ")");
      StreamReceiver rx({key});
      Sender again(id, picture, tiles, &key, REPAIR, order);
      CHECK(run(again, rx, 700, [](int n) { return n % 5 == 2; }).segments.size() == 12, "order: a transfer with repeats arrives despite loss");
    }
  }
  {  // However it is cut, every unit comes round often: a receiver that misses a code of a unit waits for its next
     // one, which must not be a whole loop away. No unit goes without a code for longer than a group takes.
    for (uint32_t last : {800u, 17500u}) {
      std::vector<Bytes> parts;
      for (uint32_t i = 0; i < 15; i++) parts.push_back(noise(i == 14 ? last : 17500, 300 + i));
      Sender tx(id, picture, parts, &key);
      std::map<uint32_t, int> at;
      uint32_t worst = 0, worstUnit = 0;
      for (int n = 0; n < 4000; n++) {
        const std::string code = tx.next(700);
        const size_t from = code.find('/', code.find('/') + 1) + 1;
        const uint32_t unit = uint32_t(std::stoul(code.substr(from, code.find('/', from) - from)));
        if (unit == 0) continue;
        if (n > 500 && at.count(unit) && uint32_t(n - at[unit]) > worst) worst = uint32_t(n - at[unit]), worstUnit = unit;
        at[unit] = n;
      }
      CHECK(worst <= GROUP_CODES, "stream: no unit waits longer than a group (last unit " + std::to_string(last) + " bytes: unit " +
                                      std::to_string(worstUnit) + " waited " + std::to_string(worst) + " codes)");
    }
  }
}

// ---- Signing ----------------------------------------------------------------------------------
// The phone's own key is a stand-in here: the real one is in secure hardware and the core never touches it, only its
// public key and the certificate it makes, which are bytes to the core. Ed25519 serves to play it.

struct Phone {
  uint8_t secret[64], pub[32];
};
static Phone phoneOf(uint8_t n) {
  Phone p;
  uint8_t seed[32];
  std::fill(seed, seed + 32, n);
  crypto_eddsa_key_pair(p.secret, p.pub, seed);
  return p;
}
static Signing signedBy(const Phone &p, const TransferId &id, uint8_t n) {
  Signing s;
  s.seed.fill(n);
  const Bytes message = certificateMessage(id, transferKeyOf(s.seed));
  uint8_t signature[64];
  crypto_eddsa_sign(signature, p.secret, message.data(), message.size());
  s.sender.assign(p.pub, p.pub + 32);
  s.certificate.assign(signature, signature + 64);
  return s;
}
// What the platform does with a header: whether the sender's key vouches for the transfer's key.
static bool vouches(const Header &h, const TransferId &id) {
  if (h.sender.size() != 32 || h.key.size() != 32 || h.certificate.size() != 64) return false;
  TransferKey key{};
  std::copy(h.key.begin(), h.key.end(), key.begin());
  const Bytes message = certificateMessage(id, key);
  return !message.empty() && crypto_eddsa_check(h.certificate.data(), h.sender.data(), message.data(), message.size()) == 0;
}
static uint32_t unitOf(const std::string &code) {
  size_t a = code.find('/');
  a = code.find('/', a + 1);
  return uint32_t(std::stoul(code.substr(a + 1)));
}
template <class F>
static bool throws(F f) {
  try {
    f();
  } catch (const std::exception &) {
    return true;
  }
  return false;
}

static void signing() {
  const Phone alice = phoneOf(1), mallory = phoneOf(2);
  const TransferId id{1, 2, 3, 4, 5, 6, 7, 8}, other{8, 7, 6, 5, 4, 3, 2, 1};
  const Key key = keyOf(Bytes(32, 0x42));
  std::array<uint8_t, 32> seed, seed2;
  seed.fill(7);
  seed2.fill(8);

  {  // The transfer's own key, and what the sender's key vouches for
    uint8_t secret[64], pub[32];
    auto copy = seed;
    crypto_eddsa_key_pair(secret, pub, copy.data());
    const TransferKey a = transferKeyOf(seed);
    CHECK(std::equal(a.begin(), a.end(), pub), "signing: the transfer's key is the public key of its seed");
    CHECK(transferKeyOf(seed2) != a, "signing: another seed gives another key");
    const Bytes m = certificateMessage(id, a);
    CHECK(m.size() > 40 && m == certificateMessage(id, a), "signing: the certificate's message is always the same for the same transfer and key");
    CHECK(m != certificateMessage(other, a) && m != certificateMessage(id, transferKeyOf(seed2)), "signing: and differs with the transfer and with the key");
  }

  {  // A unit signed, and what undoes it
    const TransferKey tk = transferKeyOf(seed);
    const Bytes plain = noise(300, 3), sealed = sealUnit(&key, id, 5, plain);
    const Bytes signedUnit = signUnit(transferSecretOf(seed), id, 5, sealed);
    CHECK(isSigned(signedUnit) && !isSigned(sealed) && signedUnit.size() == sealed.size() + SIGNATURE, "signing: a signed unit says so and is a signature longer");
    const Bytes back = checkUnit(tk, id, 5, signedUnit);
    CHECK(openUnit(back, {key}, id, 5) == plain, "signing: what a signed unit holds opens as before");
    const auto flipped = [&](size_t at) {
      Bytes c = signedUnit;
      c[at] ^= 1;
      return c;
    };
    CHECK(throws([&] { checkUnit(tk, id, 5, flipped(signedUnit.size() - 1)); }), "signing: a changed signature is refused");
    CHECK(throws([&] { checkUnit(tk, id, 5, flipped(signedUnit.size() - SIGNATURE - 1)); }), "signing: a changed unit is refused");
    CHECK(throws([&] { checkUnit(tk, id, 5, flipped(0)); }), "signing: a changed first byte is refused");
    CHECK(throws([&] { checkUnit(tk, id, 6, signedUnit); }), "signing: a unit moved to another position is refused");
    CHECK(throws([&] { checkUnit(tk, other, 5, signedUnit); }), "signing: a unit moved to another transfer is refused");
    CHECK(throws([&] { checkUnit(transferKeyOf(seed2), id, 5, signedUnit); }), "signing: a unit signed with another key is refused");
    CHECK(throws([&] { checkUnit(tk, id, 5, sealed); }), "signing: an unsigned unit is refused where one is signed");
    CHECK(throws([&] { checkUnit(tk, id, 5, Bytes(signedUnit.begin(), signedUnit.begin() + SIGNATURE)); }), "signing: a unit shorter than its signature is refused");
    CHECK(throws([&] { checkUnit(tk, id, 5, Bytes()); }), "signing: an empty unit is refused");
  }

  {  // The header carries who vouches
    Header h{"a.txt", "text/plain"};
    h.sender = Bytes(33, 0xAB);
    h.key = Bytes(32, 0xEF);
    h.certificate = Bytes(64, 0xCD);
    const Header back = openHeader(packHeader(h));
    CHECK(back.sender == h.sender && back.key == h.key && back.certificate == h.certificate, "signing: a header carries the sender's key, the transfer's key and the certificate");
    const Header plain = openHeader(packHeader(Header{"a.txt", "text/plain"}));
    CHECK(plain.sender.empty() && plain.key.empty() && plain.certificate.empty(), "signing: and a header without them has none");
    Header onlyKey{"a.txt", "text/plain"};
    onlyKey.key = Bytes(32, 1);
    CHECK(openHeader(packHeader(onlyKey)).key == onlyKey.key, "signing: a transfer's key may stand without a sender");
    const auto with = [&](auto change) {
      Header x = h;
      change(x);
      return x;
    };
    CHECK(throws([&] { packHeader(with([](Header &x) { x.key = Bytes(31, 1); })); }), "signing: a transfer key of the wrong size is not packed");
    CHECK(throws([&] { packHeader(with([](Header &x) { x.sender = Bytes(MAX_SENDER_KEY + 1, 1); })); }), "signing: a sender key too long is not packed");
    CHECK(throws([&] { packHeader(with([](Header &x) { x.certificate = Bytes(MAX_CERTIFICATE + 1, 1); })); }), "signing: a certificate too long is not packed");
    CHECK(throws([&] { packHeader(with([](Header &x) { x.certificate.clear(); })); }), "signing: a sender without a certificate is not packed");
    CHECK(throws([&] { packHeader(with([](Header &x) { x.sender.clear(); })); }), "signing: a certificate without a sender is not packed");
    CHECK(!throws([&] { packHeader(with([](Header &x) { x.sender = Bytes(MAX_SENDER_KEY, 1); x.certificate = Bytes(MAX_CERTIFICATE, 1); })); }), "signing: the longest of each is packed");
    // And what is not that on arrival is refused.
    const Bytes packed = packHeader(h);
    const std::string line(packed.begin(), packed.end());
    const auto cut = [&](const std::string &hexed, const std::string &by) {
      std::string t = line;
      const size_t at = t.find(hexed);
      if (at == std::string::npos) return packed;  // the header does not carry it: nothing is changed, and nothing will be refused
      t.replace(at, hexed.size(), by);
      return Bytes(t.begin(), t.end());
    };
    const std::string keyHex = hex(h.key.data(), h.key.size()), senderHex = hex(h.sender.data(), h.sender.size());
    CHECK(throws([&] { openHeader(cut(keyHex, keyHex.substr(2))); }), "signing: a transfer key of the wrong size is refused on arrival");
    CHECK(throws([&] { openHeader(cut(keyHex, std::string(keyHex.size(), 'z'))); }), "signing: a key that is not hexadecimal is refused");
    CHECK(throws([&] { openHeader(cut(senderHex, senderHex + std::string(2 * MAX_SENDER_KEY, 'A'))); }), "signing: a sender key too long is refused on arrival");
  }

  // A signed transfer, as it arrives
  std::vector<Bytes> segments;
  for (uint32_t i = 0; i < 6; i++) segments.push_back(noise(3000, 20 + i));
  const Header picture{"photo.webp", "image/webp", 0, 100, 100};
  struct Got {
    Header header;
    std::map<uint32_t, Bytes> segments;
    int codes = 0, failed = 0, opened = 0;
  };
  // Feeds what `next` gives (and `want` lets through) until the receiver has everything or `most` codes have gone.
  const auto feed = [](StreamReceiver &rx, auto next, auto want, int most) {
    Got got;
    while (!rx.complete() && got.codes < most) {
      const std::string code = next();
      if (!want(code)) { got.codes++; continue; }
      const Arrived a = rx.push(code, ++got.codes * 66.0);
      if (a.status == Arrived::Failed) got.failed++;
      if (a.status != Arrived::Opened) continue;
      got.opened++;
      if (a.header) got.header = *a.header;
      else got.segments[a.unit] = a.data;
    }
    return got;
  };
  const auto any = [](const std::string &) { return true; };
  const auto intact = [&](const Got &got) {
    bool ok = got.segments.size() == segments.size();
    for (uint32_t i = 0; ok && i < segments.size(); i++) ok = got.segments.at(i + 1) == segments[i];
    return ok;
  };
  const Signing sa = signedBy(alice, id, 11);

  for (const Key *k : {&key, static_cast<const Key *>(nullptr)}) {
    Sender tx(id, picture, segments, k, REPAIR, {}, &sa);
    StreamReceiver rx({key});
    const Got got = feed(rx, [&] { return tx.next(700); }, any, 5000);
    CHECK(rx.complete() && intact(got) && got.failed == 0, "signing: a signed transfer arrives whole");
    CHECK(got.header.sender == sa.sender && got.header.certificate == sa.certificate && got.header.key.size() == 32, "signing: with who vouches for it in its header");
    CHECK(vouches(got.header, id), "signing: and the sender's key does vouch for it");
  }
  {  // An unsigned transfer is as before
    Sender tx(id, picture, segments, &key);
    StreamReceiver rx({key});
    const Got got = feed(rx, [&] { return tx.next(700); }, any, 5000);
    CHECK(rx.complete() && intact(got) && got.header.key.empty() && !vouches(got.header, id), "signing: an unsigned transfer still arrives, and nobody vouches for it");
  }
  // What is refused
  const Signing sm = signedBy(mallory, id, 22);
  const auto headerOnly = [](const std::string &c) { return unitOf(c) == 0; };
  const auto segmentsOnly = [](const std::string &c) { return unitOf(c) != 0; };
  {  // A header copied by someone else, then their own segments under it
    Sender real(id, picture, segments, &key, REPAIR, {}, &sa);
    std::vector<Bytes> forged = segments;
    for (Bytes &f : forged) f = noise(f.size(), 99);
    Sender fake(id, picture, forged, &key, REPAIR, {}, &sm);
    StreamReceiver rx({key});
    feed(rx, [&] { return real.next(700); }, headerOnly, 200);
    CHECK(rx.header() && rx.header()->sender == sa.sender, "refusal: the receiver holds the real header");
    const Got got = feed(rx, [&] { return fake.next(700); }, segmentsOnly, 3000);
    CHECK(got.opened == 0 && got.failed > 0 && !rx.complete(), "refusal: segments signed by another key under a real header open nothing");
  }
  {  // Someone with the app's key seals their own content, but cannot sign it
    std::vector<Bytes> forged = segments;
    for (Bytes &f : forged) f = noise(f.size(), 98);
    Sender real(id, picture, segments, &key, REPAIR, {}, &sa);
    Sender fake(id, picture, forged, &key);
    StreamReceiver rx({key});
    feed(rx, [&] { return real.next(700); }, headerOnly, 200);
    const Got got = feed(rx, [&] { return fake.next(700); }, segmentsOnly, 3000);
    CHECK(got.opened == 0 && got.failed > 0 && !rx.complete(), "refusal: an unsigned segment is refused where the header says all are signed");
  }
  {  // The other way: a signed segment where the header says nothing is signed
    Sender plain(id, picture, segments, &key);
    Sender real(id, picture, segments, &key, REPAIR, {}, &sa);
    StreamReceiver rx({key});
    feed(rx, [&] { return plain.next(700); }, headerOnly, 200);
    CHECK(rx.header() && rx.header()->key.empty(), "refusal: the receiver holds a header that signs nothing");
    const Got got = feed(rx, [&] { return real.next(700); }, segmentsOnly, 3000);
    CHECK(got.opened == 0 && got.failed > 0, "refusal: a signed segment is refused where the header signs nothing");
  }
  {  // A unit of one transfer, called by the name of another
    Sender otherTx(other, picture, segments, &key, REPAIR, {}, &sa);
    Sender real(id, picture, segments, &key, REPAIR, {}, &sa);
    StreamReceiver rx({key});
    feed(rx, [&] { return real.next(700); }, headerOnly, 200);
    const std::string from = hex(other.data(), other.size()), to = hex(id.data(), id.size());
    const Got got = feed(rx, [&] {
      std::string c = otherTx.next(700);
      const size_t at = c.find(from);
      if (at != std::string::npos) c.replace(at, from.size(), to);
      return c;
    }, segmentsOnly, 3000);
    CHECK(got.opened == 0 && got.failed > 0, "refusal: a unit of another transfer, renamed, opens nothing");
  }
  {  // The certificate of one transfer does not stand for another
    Header h = openHeader(packHeader(Header{"x", "text/plain"}));
    const Signing other2 = signedBy(alice, other, 33);
    h.sender = other2.sender;
    h.certificate = other2.certificate;
    const TransferKey tk = transferKeyOf(sa.seed);
    h.key.assign(tk.begin(), tk.end());
    CHECK(!vouches(h, id), "refusal: a certificate made for one transfer's key does not vouch for another's");
    const Signing mine = signedBy(alice, id, 11);
    h.sender = mine.sender;
    h.certificate = mine.certificate;
    CHECK(vouches(h, id) && !vouches(h, other), "refusal: and one made for this transfer vouches for it alone");
    h.sender = Bytes(alice.pub, alice.pub + 32);
    h.sender[0] ^= 1;
    CHECK(!vouches(h, id), "refusal: a certificate does not vouch under another sender's key");
  }
  {  // Signed segments cannot be opened before the header says whose they are
    Sender tx(id, picture, segments, &key, REPAIR, {}, &sa);
    StreamReceiver rx({key});
    const Got early = feed(rx, [&] { return tx.next(700); }, segmentsOnly, 400);
    CHECK(early.opened == 0 && !rx.header(), "refusal: signed segments wait for the header");
    const Got rest = feed(rx, [&] { return tx.next(700); }, any, 6000);
    CHECK(rx.complete() && rest.header.key.size() == 32, "refusal: and arrive once it is there");
  }
  {  // Bounds on the sender
    const auto refused = [&](const Signing &s, size_t size) {
      return throws([&] { Sender tx(id, Header{"x", "application/octet-stream"}, {Bytes(size)}, nullptr, REPAIR, {}, &s); });
    };
    CHECK(!refused(sa, MAX_UNIT - 64 - SIGNATURE), "bounds: a segment that fits a unit once signed is accepted");
    CHECK(refused(sa, MAX_UNIT - 64), "bounds: a segment that fits a unit, but not once signed, is refused");
    Signing wrong = sa;
    wrong.sender = Bytes(MAX_SENDER_KEY + 1, 1);
    CHECK(refused(wrong, 10), "bounds: a sender key too long is refused");
    wrong = sa;
    wrong.certificate = Bytes(MAX_CERTIFICATE + 1, 1);
    CHECK(refused(wrong, 10), "bounds: a certificate too long is refused");
    wrong = sa;
    wrong.certificate.clear();
    CHECK(refused(wrong, 10), "bounds: a sender with no certificate is refused");
  }
}

// The greeting's keyed stream: the same for the same (key, minute, nonce), unrelated otherwise, and bounded.
static void greeting() {
  const Key a{1}, b{2};
  const Bytes n1{1, 2}, n2{1, 3};
  const Bytes base = hush(a, 100, n1, 1085);
  CHECK(base.size() == 1085 && hush(a, 100, n1, 1085) == base, "hush: repeatable");
  CHECK(hush(a, 100, n1, 40) == Bytes(base.begin(), base.begin() + 40), "hush: a shorter stream is the start of a longer one");
  CHECK(hush(b, 100, n1, 1085) != base && hush(a, 101, n1, 1085) != base && hush(a, 100, n2, 1085) != base, "hush: key, minute and nonce each change it");
  CHECK(hush(a, 100, {}, 2) != Bytes(base.begin(), base.begin() + 2), "hush: no nonce is not a nonce of zeros");
  CHECK(hush(a, 100, n1, 0).empty(), "hush: nothing asked, nothing given");
  CHECK(!error([&] { hush(a, 100, n1, MAX_HUSH); }).size() && hush(a, 100, n1, MAX_HUSH).size() == MAX_HUSH, "hush: the most is given");
  CHECK(!error([&] { hush(a, 100, n1, MAX_HUSH + 1); }).empty(), "bounds: a stream longer than the most is refused");
  CHECK(!error([&] { hush(a, 100, Bytes(MAX_HUSH_NONCE + 1, 1), 8); }).empty(), "bounds: a nonce longer than the most is refused");
  CHECK(error([&] { hush(a, 100, Bytes(29, 1), 8); }).empty() && error([&] { hush(a, 100, Bytes(64, 1), 8); }).empty(), "hush: the label of a feedback frame and its nonce fit, up to 64 bytes");
  size_t ones = 0;
  for (const uint8_t x : base) for (int i = 0; i < 8; i++) ones += (x >> i) & 1;
  CHECK(ones > base.size() * 8 * 0.47 && ones < base.size() * 8 * 0.53, "hush: about half the bits are set");
}

// ---- The greeting as sound (chirp.hpp; docs/protocol.md, Greeting). The same cases as the reference in app/test/chirp.test.ts. ----

namespace {
struct Rng {
  uint32_t state;
  double next() { state = state * 1664525u + 1013904223u; return double(state) / 4294967296.0; }
  double gauss() { return std::sqrt(-2 * std::log(next() + 1e-12)) * std::cos(2 * M_PI * next()); }
};
Key chirpKey(uint8_t seed) { Key k{}; for (size_t i = 0; i < k.size(); i++) k[i] = uint8_t(seed * 31 + i * 7); return k; }
Hush hushFor(const Key &k) { return [k](uint32_t minute, const Bytes &nonce, size_t n) { return hush(k, minute, nonce, n); }; }
Bytes printOf(int seed) { Bytes b(8); for (size_t i = 0; i < 8; i++) b[i] = uint8_t(seed * 31 + i * 7 + (i == 0 ? 2 : 0)); return b; }
constexpr uint32_t MINUTE = 29000123;
const std::vector<uint32_t> AROUND = {MINUTE - 1, MINUTE, MINUTE + 1};

struct Air { double snr = -1000, ppm = 0, echoMs = 0, echoGain = 0.4, lead = 0.3, tail = 0.5, gain = 1, hum = 0; };
// What a microphone might hear: the sound, a little late, quieter, with an echo, white noise at `snr` dB under it, and a loud low hum.
std::vector<float> airOf(const std::vector<float> &sound, double rate, const Air &o, Rng &rng) {
  const size_t lead = size_t(std::lround(rate * o.lead)), tail = size_t(std::lround(rate * o.tail)), d = size_t(std::lround(rate * o.echoMs / 1000));
  std::vector<double> x(lead + sound.size() + tail, 0.0);
  const double stretch = 1 + o.ppm * 1e-6;
  for (size_t i = 0; i < sound.size(); i++) {
    const size_t j = lead + size_t(std::llround(double(i) * stretch));
    x[j] += sound[i] * o.gain;
    if (d && j + d < x.size()) x[j + d] += sound[i] * o.gain * o.echoGain;
  }
  if (o.snr > -999) {
    double p = 0; for (const float v : sound) p += double(v) * v;
    p = (p / double(sound.size())) * o.gain * o.gain;
    const double sigma = std::sqrt(p / std::pow(10.0, o.snr / 10));
    for (double &v : x) v += rng.gauss() * sigma;
  }
  if (o.hum > 0) for (size_t i = 0; i < x.size(); i++) x[i] += o.hum * (std::sin(2 * M_PI * 120 * double(i) / rate) + 0.7 * std::sin(2 * M_PI * 1000 * double(i) / rate) + 0.5 * std::sin(2 * M_PI * 3100 * double(i) / rate));
  return std::vector<float>(x.begin(), x.end());
}
std::vector<Found> readAll(const std::vector<float> &pcm, double rate, const std::vector<uint32_t> &minutes, const std::vector<Hush> &hushes, const std::vector<Shape> &shapes = {GREETING}, const std::vector<double> &drops = {0}) {
  return chirpRead(pcm.data(), pcm.size(), rate, minutes, hushes, shapes, drops);
}
}  // namespace

static void chirpTests() {
  const Hush H = hushFor(chirpKey(1)), OTHER = hushFor(chirpKey(2));
  const Bytes nonce = {0x12, 0xab};
  Rng rng{23};

  {  // a greeting is the fingerprint, read back from what the air carries, in about two seconds
    const Bytes id = printOf(1);
    const auto sound = chirpMake(GREETING, id, MINUTE, nonce, H, 48000);
    const double seconds = double(sound.size()) / 48000;
    CHECK(seconds > 1.8 && seconds < 2.2, "chirp: a greeting lasts about two seconds");
    const auto got = readAll(airOf(sound, 48000, {}, rng), 48000, AROUND, {H});
    CHECK(got.size() == 1 && got[0].data == id && got[0].nonce == nonce && got[0].minute == MINUTE && got[0].hush == 0 && got[0].drop == 0, "chirp: read back with its nonce and minute");
    CHECK(got.size() == 1 && got[0].level >= 0 && got[0].level <= 60, "chirp: a level is from 0 to 60 decibels");
  }
  for (const double rate : {44100.0, 48000.0, 96000.0}) {  // the rates phones record at
    const Bytes id = printOf(4);
    const auto got = readAll(airOf(chirpMake(GREETING, id, MINUTE, nonce, H, rate), rate, {}, rng), rate, AROUND, {H});
    CHECK(got.size() == 1 && got[0].data == id, "chirp: works at " + std::to_string(int(rate)) + " Hz");
  }
  {  // a rate that cannot carry the band is refused
    bool refused = false;
    try { chirpMake(GREETING, printOf(1), MINUTE, nonce, H, 32000); } catch (const std::exception &) { refused = true; }
    CHECK(refused, "chirp: 32 kHz cannot carry the band");
    CHECK(readAll(std::vector<float>(48000 * 3), 32000, AROUND, {H}).empty(), "chirp: nothing is read at a refused rate");
  }
  {  // noise, an echo, a clock that is a little off and a loud hum
    int right = 0;
    const int trials = 12;
    for (int t = 0; t < trials; t++) {
      const double rate = t % 2 ? 44100 : 48000;
      const Bytes id = printOf(10 + t);
      Air o; o.snr = 0; o.ppm = 80; o.echoMs = 4 + rng.next() * 20; o.lead = 0.1 + rng.next() * 0.5; o.gain = 0.1; o.hum = 0.15;
      const auto got = readAll(airOf(chirpMake(GREETING, id, MINUTE, Bytes{uint8_t(t), uint8_t(255 - t)}, H, rate), rate, o, rng), rate, AROUND, {H});
      if (got.size() == 1 && got[0].data == id) right++;
    }
    CHECK(right >= 11, "chirp: survives noise, echo, clock drift and hum: " + std::to_string(right) + " of 12");
  }
  {  // the minute before and after still reads; two minutes away does not
    const Bytes id = printOf(5);
    for (const int off : {-1, 0, 1}) CHECK(readAll(airOf(chirpMake(GREETING, id, MINUTE + off, nonce, H, 48000), 48000, {}, rng), 48000, AROUND, {H}).size() == 1, "chirp: a minute off by " + std::to_string(off));
    for (const int off : {-2, 2}) CHECK(readAll(airOf(chirpMake(GREETING, id, MINUTE + off, nonce, H, 48000), 48000, {}, rng), 48000, AROUND, {H}).empty(), "chirp: a minute off by " + std::to_string(off) + " reads nothing");
  }
  {  // another build of the app, with another key, hears nothing; with both keys, it says which read it
    const auto sound = airOf(chirpMake(GREETING, printOf(6), MINUTE, nonce, H, 48000), 48000, {}, rng);
    CHECK(readAll(sound, 48000, AROUND, {OTHER}).empty(), "chirp: another key reads nothing");
    const auto both = readAll(sound, 48000, AROUND, {OTHER, H});
    CHECK(both.size() == 1 && both[0].hush == 1, "chirp: which key read it");
  }
  {  // two greetings in one recording are both read
    const Bytes a = printOf(20), b = printOf(21);
    const auto x = chirpMake(GREETING, a, MINUTE, Bytes{9, 9}, H, 48000), y = chirpMake(GREETING, b, MINUTE, Bytes{8, 8}, H, 48000);
    std::vector<float> rec(48000 * 2 + x.size() + y.size() + 48000, 0.f);
    std::copy(x.begin(), x.end(), rec.begin() + 24000);
    std::copy(y.begin(), y.end(), rec.begin() + 24000 + long(x.size()) + 48000);
    const auto got = readAll(rec, 48000, AROUND, {H});
    CHECK(got.size() == 2 && got[0].data == a && got[1].data == b, "chirp: two greetings in one recording");
  }
  {  // silence, room noise and music are not greetings
    CHECK(readAll(std::vector<float>(48000 * 5), 48000, AROUND, {H}).empty(), "chirp: silence");
    std::vector<float> noise(48000 * 6), music(48000 * 6);
    for (auto &v : noise) v = float(rng.gauss() * 0.2);
    for (size_t i = 0; i < music.size(); i++) music[i] = float(0.3 * std::sin(2 * M_PI * 440 * double(i) / 48000) + 0.2 * std::sin(2 * M_PI * 660 * double(i) / 48000));
    CHECK(readAll(noise, 48000, AROUND, {H}).empty(), "chirp: room noise");
    CHECK(readAll(music, 48000, AROUND, {H}).empty(), "chirp: music");
  }
  {  // a steady tone in the band (a pest repeller) is not a greeting and does not keep the reader busy
    std::vector<float> tone(48000 * 16);
    for (size_t i = 0; i < tone.size(); i++) tone[i] = float(0.3 * std::sin(2 * M_PI * 18300 * double(i) / 48000));
    const auto t0 = std::chrono::steady_clock::now();
    CHECK(readAll(tone, 48000, AROUND, {H}, {GREETING}, {0, 2000, 3500}).empty(), "chirp: a steady tone in the band");
    CHECK(std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count() < 2.0, "chirp: a steady tone does not keep it busy");
  }
  {  // a burst that damages the greeting gives nothing, not another key
    auto sound = chirpMake(GREETING, printOf(7), MINUTE, nonce, H, 48000);
    for (size_t i = sound.size() / 2; i < sound.size() / 2 + 4000; i++) sound[i] = float(rng.gauss() * 0.5);
    for (const auto &f : readAll(airOf(sound, 48000, {}, rng), 48000, AROUND, {H})) CHECK(f.data == printOf(7), "chirp: a damaged greeting is not another key");
  }
  {  // a recording longer than the bound is read from its end
    const Bytes id = printOf(8);
    const auto s = chirpMake(GREETING, id, MINUTE, nonce, H, 48000);
    std::vector<float> rec(48000 * 50, 0.f);
    std::copy(s.begin(), s.end(), rec.begin() + 48000 * 3);       // in the first ten seconds: out of reach
    CHECK(readAll(rec, 48000, AROUND, {H}).empty(), "chirp: only the last 40 seconds are read");
    std::copy(s.begin(), s.end(), rec.begin() + 48000 * 20);
    CHECK(readAll(rec, 48000, AROUND, {H}).size() == 1, "chirp: a greeting in the last 40 seconds is read");
  }
  {  // a frame of another shape has a sweep and tones of its own: only a reader of that shape reads it
    const Shape other{Bytes{'x', 'y'}, 2, 4};
    const Bytes data = {1, 2, 3, 4};
    const auto sound = airOf(chirpMake(other, data, MINUTE, nonce, H, 48000), 48000, {}, rng);
    const auto got = readAll(sound, 48000, AROUND, {H}, {GREETING, other});
    CHECK(got.size() == 1 && got[0].shape == 1 && got[0].data == data, "chirp: a frame of another shape says which shape it is");
    CHECK(readAll(sound, 48000, AROUND, {H}, {GREETING}).empty(), "chirp: the greeting's reader does not read another shape");
  }
  {  // a greeting sent lower is read in that band, and says which
    const Bytes id = printOf(9);
    const auto sound = airOf(chirpMake(GREETING, id, MINUTE, nonce, H, 48000, Tune{2000, 0.8}), 48000, {}, rng);
    CHECK(readAll(sound, 48000, AROUND, {H}, {GREETING}, {0}).empty(), "chirp: a lowered greeting is not read in the plain band");
    const auto got = readAll(sound, 48000, AROUND, {H}, {GREETING}, {0, 2000, 3500});
    CHECK(got.size() == 1 && got[0].data == id && got[0].drop == 2000, "chirp: a lowered greeting says which band");
  }
  {  // the replay is the same greeting 16 kHz lower: the same length, and not a greeting in the band
    const Bytes id = printOf(11);
    const auto plain = chirpMake(GREETING, id, MINUTE, nonce, H, 48000), low = chirpReplay(GREETING, id, MINUTE, nonce, H, 48000, 0.5);
    CHECK(plain.size() == low.size(), "chirp: a replay is as long as the greeting");
    float peak = 0; for (const float v : low) peak = std::max(peak, std::fabs(v));
    CHECK(peak <= 0.5f + 1e-6f && peak > 0.3f, "chirp: a replay is at most `gain` of the full scale");
    CHECK(readAll(airOf(low, 48000, {}, rng), 48000, AROUND, {H}).empty(), "chirp: a replay is not a greeting");
  }
  {  // how loud a greeting came in against its room: louder in the same room reads higher
    const Bytes id = printOf(12);
    const auto sound = chirpMake(GREETING, id, MINUTE, nonce, H, 48000);
    Air quiet; quiet.snr = 3; Air loud; loud.snr = 25;
    const auto a = readAll(airOf(sound, 48000, quiet, rng), 48000, AROUND, {H}), b = readAll(airOf(sound, 48000, loud, rng), 48000, AROUND, {H});
    CHECK(a.size() == 1 && b.size() == 1 && b[0].level > a[0].level, "chirp: a louder greeting reads higher");
  }
  {  // bounds: arguments that cannot be sent are refused
    auto refuses = [&](auto f) { try { f(); } catch (const std::exception &) { return true; } return false; };
    CHECK(refuses([&] { chirpMake(GREETING, Bytes(7), MINUTE, nonce, H, 48000); }), "chirp: data of the wrong length");
    CHECK(refuses([&] { chirpMake(GREETING, printOf(1), MINUTE, Bytes(3), H, 48000); }), "chirp: a nonce of the wrong length");
    CHECK(refuses([&] { chirpMake(GREETING, printOf(1), MINUTE, nonce, H, 48000, Tune{9000, 0.25}); }), "chirp: a band lowered too far");
  }
  {  // fast: 16 seconds of recording with a greeting in it, read in three bands, well within a second even unoptimised
    std::vector<float> rec(48000 * 16, 0.f);
    const auto s = chirpMake(GREETING, printOf(13), MINUTE, nonce, H, 48000);
    std::copy(s.begin(), s.end(), rec.begin() + 48000 * 5);
    const auto t0 = std::chrono::steady_clock::now();
    const auto got = readAll(rec, 48000, AROUND, {H}, {GREETING}, {0, 2000, 3500});
    const double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    CHECK(got.size() == 1, "chirp: read in three bands");
    CHECK(secs < 1.0, "chirp: 16 seconds of recording read in " + std::to_string(secs) + " s");
    std::printf("chirp: 16 s of recording, three bands: %.1f ms\n", secs * 1000);
  }
}

int main(int argc, char **argv) {
  if (argc < 2) { std::fprintf(stderr, "no vectors file\n"); return 2; }
  for (int i = 1; i < argc; i++) runFile(argv[i]);
  adverse();
  adverseUnits();
  adverseQr();
  densest();
  retune();
  senderBounds();
  streaming();
  signing();
  greeting();
  chirpTests();
  smallPieces();
  sameGrid();

  // 6 MiB of noise, more than any app has been willing to send, in segments as large as a unit may be, at the densest a
  // code may be: send and receive. Only a segment's size and the number of segments are bounded, not the whole.
  constexpr size_t BIG = 6u << 20, PART = 65000;
  std::mt19937 gen(7);
  std::vector<Bytes> parts;
  for (size_t i = 0; i < BIG / PART + 1; i++) parts.push_back(Bytes(i < BIG / PART ? PART : BIG % PART));
  for (auto &p : parts)
    for (auto &x : p) x = uint8_t(gen());
  const auto t0 = std::chrono::steady_clock::now();
  Sender tx(TransferId{7}, Header{"big.bin", "application/octet-stream"}, parts, nullptr);
  StreamReceiver rx({});
  uint32_t codes = 0, opened = 0;
  bool same = true;
  while (!rx.complete() && codes < 100000) {
    const Arrived a = rx.push(tx.next(MAX_B), codes++ * 66.0);
    if (a.status == Arrived::Opened && !a.header) same = same && a.data == parts[a.unit - 1], opened++;
  }
  const double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
  CHECK(same && rx.complete() && opened == parts.size(), "6 MiB round trip");
  std::printf("%d vectors and transfers; %zu MiB in %zu segments: %u codes, send and receive %.2f s\n", checked, size_t(BIG >> 20), parts.size(), codes, secs);
  if (failures) std::fprintf(stderr, "%d failures\n", failures);
  return failures ? 1 : 0;
}
