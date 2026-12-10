// Checks the C++ core against the vector files (test/vectors/, and the vectors of spec/steganoscope.yaml
// as test/native.test.mjs writes them) and against what it must refuse, and times a 4 MiB transfer.
// primitives.txt and sealing.txt are fixed: they were produced by the JavaScript implementation this
// core replaced, and hold what the transfer is built from: the masks, SHA-256 and XChaCha20-Poly1305
// under HMAC-derived keys. The vectors of the units and the transfer come from this core itself: they
// stop the format changing unnoticed, they do not show it agrees with anything else.
// Usage: test <vectors file>...
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <fstream>
#include <random>
#include <sstream>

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
  std::vector<Bytes> segments;
  std::vector<std::string> codes;
};

static void runCase(const Case &c) {
  if (c.name.empty()) return;
  Sender tx(c.id, c.header, c.segments, c.key ? &*c.key : nullptr);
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
      // The sealing of the JavaScript this core replaced: key, inner, then 0x06 || key id (8) || nonce (24) ||
      // cipher || mac. The key id is only part of what is authenticated here.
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
    } else if (kind == "header") {  // packed, name, mime, segments, width, height, strip, wave, content
      checked++;
      Header h;
      const Bytes packed = field(ls);
      h.name = text(ls), h.mime = text(ls);
      ls >> h.segments >> h.width >> h.height >> h.strip;
      h.wave = field(ls), h.content = field(ls);
      CHECK(packHeader(h) == packed, "header " + h.name + ": packing");
      const Header o = openHeader(packed);
      CHECK(o.name == h.name && o.mime == h.mime && o.segments == h.segments && o.width == h.width && o.height == h.height && o.strip == h.strip &&
                o.wave == h.wave && o.content == h.content,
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
    } else if (kind == "transfer") {  // name, key or -, transfer, density, then the header as for `header`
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
      ls >> current.header.width >> current.header.height >> current.header.strip;
      current.header.wave = field(ls);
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
  const Bytes header = packHeader(Header{name, "text/plain", 0, 0, 0, 0, Bytes(words.begin(), words.end())});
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
    const std::string line = "text/plain " + name + " 0 0 0 0 -\n";
    CHECK(error([&] { openHeader(Bytes(line.begin(), line.end())); }) == "malformed container", "header: accepted the name " + name);
  }
  for (const std::string &rest : std::vector<std::string>{" 0 0 0 0 -", "x 0 0 0 0 -", "1 0 0 -", "12345678 0 0 0 0 -", "0 0 0 0 A", "0 0 0 0 0G", "0 0 0 0 " + std::string(130, 'A'), "0 0 0 0 -x"}) {
    const std::string line = "text/plain n " + rest + "\n";
    CHECK(!error([&] { openHeader(Bytes(line.begin(), line.end())); }).empty(), "header: accepted " + rest);
  }
  const std::string odd = "xx  0 0 0 0 -\n";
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
    Header h{std::string(60, 'n') + ".webp", "image/webp", 0, 1600, 1200, 400};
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
  const Header picture{"photo.webp", "image/webp", 0, 1600, 1200, 100};
  const auto intact = [&](const Got &got) {
    bool ok = got.header.segments == 12 && got.header.width == 1600 && got.header.height == 1200 && got.header.strip == 100 && got.segments.size() == 12;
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
    Sender tx(id, Header{"a.aac", "audio/aac", 0, 24000, 2000, 0, {}, {0, 128, 255}}, pieces, &key, 80);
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
    Sender still(id, Header{"a.aac", "audio/aac", 0, 900, 900, 0, {}, {0, 128, 255}}, {noise(20, 6)}, &key);
    StreamReceiver heard({key});
    const Arrived first = heard.push(still.next(700), 0), again = heard.push(still.next(700), 66);
    CHECK(first.header && first.header->wave == (Bytes{0, 128, 255}) && first.header->width == 900, "header: carries the loudness");
    CHECK(again.status == Arrived::Seen && again.id == "0102030405060708", "stream: a code seen again says so");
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

int main(int argc, char **argv) {
  if (argc < 2) { std::fprintf(stderr, "no vectors file\n"); return 2; }
  for (int i = 1; i < argc; i++) runFile(argv[i]);
  adverse();
  adverseUnits();
  adverseQr();
  densest();
  retune();
  streaming();
  smallPieces();
  sameGrid();

  // 4 MiB of noise in segments as large as a unit may be, at the densest a code may be: send and receive.
  std::mt19937 gen(7);
  std::vector<Bytes> parts;
  for (size_t i = 0; i < MAX_LEN / 65000 + 1; i++) parts.push_back(Bytes(i < MAX_LEN / 65000 ? 65000 : MAX_LEN % 65000));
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
  CHECK(same && rx.complete() && opened == parts.size(), "4 MiB round trip");
  std::printf("%d vectors and transfers; 4 MiB in %zu segments: %u codes, send and receive %.2f s\n", checked, parts.size(), codes, secs);
  if (failures) std::fprintf(stderr, "%d failures\n", failures);
  return failures ? 1 : 0;
}
