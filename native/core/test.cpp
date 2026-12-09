// Checks the C++ core against vector files (test/vectors/streams.txt, and the vectors of
// spec/steganoscope.yaml as test/native.test.mjs writes them) and times a 4 MiB transfer.
// streams.txt is fixed: it was produced by the JavaScript implementation this core replaced.
// Usage: test <vectors file>...
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <fstream>
#include <random>
#include <sstream>

#include "containers.hpp"
#include "qr.hpp"
#include "steganoscope.hpp"

using namespace steganoscope;

static int failures = 0;
#define CHECK(cond, what) do { if (!(cond)) { failures++; std::fprintf(stderr, "FAIL %s\n", std::string(what).c_str()); } } while (0)

static Bytes unhex(const std::string &s) {
  Bytes out;
  if (s == "-") return out;
  for (size_t i = 0; i + 1 < s.size(); i += 2) out.push_back(uint8_t(std::stoi(s.substr(i, 2), nullptr, 16)));
  return out;
}

static int frames = 0, feeds = 0, cases = 0, containers = 0;

// A field of a vector line: hex, or "-" for nothing.
static Bytes field(std::istringstream &ls) {
  std::string s;
  ls >> s;
  return s == "-" ? Bytes() : unhex(s);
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

static void runFile(const char *path) {
  std::ifstream in(path);
  CHECK(in.good(), std::string("no vectors file ") + path);
  std::string line, name;
  Bytes container;
  std::optional<Encoder> enc;
  Receiver rx;
  bool done = true, fed = false;
  auto finish = [&] { CHECK(done || !fed, "case " + name + ": the reception did not complete"); };

  while (std::getline(in, line)) {
    std::istringstream ls(line);
    std::string kind;
    ls >> kind;
    const std::string rest = line.size() > kind.size() ? line.substr(kind.size() + 1) : "";
    if (kind == "mask") {
      uint32_t seed, n; std::string bits;
      ls >> seed >> n >> bits;
      const auto m = mask(seed, n);
      std::string got;
      for (uint32_t j = 0; j < n; j++) got += char('0' + ((m[j / 64] >> (j % 64)) & 1));
      CHECK(got == bits, "mask " + std::to_string(seed));
    } else if (kind == "sha256") {
      std::string a, b;
      ls >> a >> b;
      const Bytes in = unhex(a);
      CHECK(hex(sha256(in.data(), in.size()).data(), 32) == b, "sha256 of " + std::to_string(in.size()) + " bytes");
    } else if (kind == "case") {
      finish();
      cases++;
      uint32_t block;
      ls >> name >> block;
      std::getline(in, line);
      container = unhex(line.substr(10));
      enc.emplace(container, block);
      rx = Receiver();
      done = fed = false;
    } else if (kind == "base45") {
      std::string a, b;
      ls >> a;
      std::getline(ls >> std::ws, b);
      const Bytes raw = unhex(a);
      CHECK(b45encode(raw.data(), raw.size()) == b, "base45 encode " + b);
      CHECK(b45decode(b) == raw, "base45 decode " + b);
    } else if (kind == "streamid") {
      std::string a, b;
      ls >> a >> b;
      CHECK(streamId(unhex(a)) == b, "stream id " + b);
    } else if (kind == "frame") {
      const size_t sp = rest.find(' ');
      const uint32_t seed = uint32_t(std::stoul(rest.substr(0, sp)));
      CHECK(enc->frame(seed) == rest.substr(sp + 1), "case " + name + ": frame " + std::to_string(seed));
      frames++;
    } else if (kind == "feed") {
      feeds++;
      fed = true;
      if (done) continue;
      const auto r = rx.push(rest, 0);
      CHECK(r.status == Pushed::Progress || r.status == Pushed::Complete, "case " + name + ": a valid frame was not taken");
      if (r.status == Pushed::Complete) {
        CHECK(r.container == container, "case " + name + ": wrong container");
        CHECK(rx.push(rest, 0).status == Pushed::Ignored, "case " + name + ": completed stream not closed");
        done = true;
      }
    } else if (kind == "reject") {
      CHECK(!parseFrame(rest), "accepted: " + rest);
    } else if (kind == "keyid") {
      const Key key = keyOf(field(ls));
      std::string want;
      ls >> want;
      CHECK(hex(keyId(key).data(), 8) == want, "key id " + want);
    } else if (kind == "seal") {  // key, inner, sealed
      containers++;
      const Key key = keyOf(field(ls));
      const Bytes inner = field(ls), sealed = field(ls);
      const std::string what = "sealing " + std::to_string(inner.size()) + " bytes";
      CHECK(seal(key, inner) == sealed, what);
      CHECK(unseal(sealed, {Key{}, key}) == inner, what + ": opening");
    } else if (kind == "pack") {  // name, mime, bytes, container
      containers++;
      const std::string fileName = text(ls), mime = text(ls);
      const Bytes bytes = field(ls), want = field(ls);
      CHECK(packFile(fileName, mime, bytes.data(), bytes.size()) == want, "packing " + fileName);
      const FileItem f = openFile(want);
      CHECK(f.name == (fileName.empty() ? "file" : fileName) && f.bytes == bytes, "opening " + fileName);
    } else if (kind == "open") {  // key, container, name, mime, bytes
      containers++;
      const Key key = keyOf(field(ls));
      const Bytes c = field(ls);
      const std::string fileName = text(ls), mime = text(ls);
      const Bytes bytes = field(ls);
      const FileItem f = openContainer(c, {key});
      CHECK(f.name == fileName && f.mime == mime && f.bytes == bytes, "opening " + fileName);
    } else if (kind == "refuse") {  // key, container, message
      containers++;
      const Key key = keyOf(field(ls));
      const Bytes c = field(ls);
      std::string message;
      std::getline(ls >> std::ws, message);
      CHECK(error([&] { openContainer(c, {key}); }) == message, "not refused: " + message);
    }
  }
  finish();
}

static Bytes noise(size_t n, uint32_t seed) {
  std::mt19937 g(seed);
  Bytes c(n);
  for (auto &x : c) x = uint8_t(g());
  return c;
}

// What opening a container must refuse.
static void adverseContainers() {
  const Key key = keyOf(noise(32, 11)), other = keyOf(noise(32, 12));
  const std::string name = "plan.txt", words = "meet at the stadium at 6";
  const Bytes file = packFile(name, "text/plain", reinterpret_cast<const uint8_t *>(words.data()), words.size());
  const Bytes sealed = seal(key, file);
  CHECK(std::search(sealed.begin(), sealed.end(), name.begin(), name.end()) == sealed.end(), "sealed: the name does not show");
  CHECK(std::search(sealed.begin(), sealed.end(), words.begin(), words.end()) == sealed.end(), "sealed: the content does not show");
  CHECK(openContainer(sealed, {other, key}).name == name, "sealed: any of the keys opens");
  CHECK(openContainer(file, {}).name == name, "unsealed: opens without keys");
  CHECK(!unseal(sealed, {other}), "sealed: no key, nothing");
  CHECK(error([&] { openContainer(sealed, {other}); }) == "sealed with a key this build does not have", "sealed: no key, refused");
  for (const size_t i : {size_t(0), size_t(1), size_t(9), size_t(33), sealed.size() - 1}) {
    Bytes bad = sealed;
    bad[i] ^= 1;
    CHECK(!error([&] { openContainer(bad, {key}); }).empty(), "sealed: changed byte " + std::to_string(i) + " accepted");
  }
  for (size_t n = 0; n < 49; n++)
    CHECK(!error([&] { openContainer(Bytes(sealed.begin(), sealed.begin() + n), {key}); }).empty(), "sealed: cut to " + std::to_string(n));
  CHECK(error([&] { openContainer(seal(key, sealed), {key}); }) == "unknown container type", "sealed: no nesting");
  for (const std::string meta : {"text/plain x", "text/plain %\n", "text/plain %4\n", "text/plain %ZZ\n", "text/plain %FF\n", "text/plain %C0%AF\n"}) {
    Bytes c{TAG_FILE};
    c.insert(c.end(), meta.begin(), meta.end());
    CHECK(error([&] { openFile(c); }) == "malformed container", "file: accepted " + meta);
  }
  Bytes odd{TAG_FILE, 0xff, '\n'};
  CHECK(openFile(odd).mime == "application/octet-stream", "file: an odd type is not passed on");
}

// The codes drawn for the frames.
static void adverseQr() {
  const Encoder e(noise(60000, 5), 700);
  const Bytes q = qrPixels(e.frame(1));
  size_t side = 0;
  while (side * side < q.size()) side++;
  CHECK(side * side == q.size() && (side - 8 - 21) % 4 == 0, "QR: a square of a QR version");
  bool quiet = true;
  for (size_t y = 0; y < side; y++)
    for (size_t x = 0; x < side; x++)
      if (x < 4 || y < 4 || x >= side - 4 || y >= side - 4) quiet = quiet && q[y * side + x] == 255;
  CHECK(quiet, "QR: quiet zone");
  for (size_t i = 0; i < 7; i++) CHECK(q[4 * side + 4 + i] == 0 && q[(4 + i) * side + 4] == 0, "QR: finder pattern");
  CHECK(qrPixels(e.frame(1)) == q && qrPixels(e.frame(2)) != q, "QR: follows the text");
  CHECK(!error([] { qrPixels(std::string(5000, 'A')); }).empty(), "QR: too long a text is refused");
  CHECK(blockFor(1000, 700) == 700 && blockFor(MAX_LEN, 700) == 1024, "block size");
}

// What the receiver must refuse or survive.
static void adverse() {
  const std::string protocol(PROTOCOL);
  CHECK(b45decode("GGW") == std::nullopt && b45decode("a") == std::nullopt, "base45: bad input refused");
  for (size_t n = 0; n < 12; n++) {
    const Bytes x = noise(n, uint32_t(n));
    CHECK(b45decode(b45encode(x.data(), x.size())) == x, "base45 round trip of " + std::to_string(n));
  }

  const Encoder e(noise(3000, 1), 300);
  CHECK(e.frame(1).find_first_not_of("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:") == std::string::npos, "frames are QR alphanumeric");
  CHECK(!parseFrame("HTTPS://STEGANOSCOPE.APP/SCAN"), "a link is not a frame");
  CHECK(!parseFrame("STG000000/0123456789ABCDEF/1/4/1/000000"), "another revision is not read");

  {  // a frame whose n or len disagrees with its stream is ignored, not merged
    Receiver rx;
    CHECK(rx.push(e.frame(1), 0).status == Pushed::Progress, "mismatch: first frame taken");
    const std::string f = e.frame(2), prefix = protocol + '/' + e.id + '/';
    CHECK(rx.push(prefix + std::to_string(e.n + 1) + f.substr(f.find('/', prefix.size())), 0).status == Pushed::Ignored, "mismatch: ignored");
  }
  {  // a completed stream is delivered exactly once
    Receiver rx;
    int completed = 0;
    for (uint32_t s = 1; s < 60; s++) completed += rx.push(e.frame(s), 0).status == Pushed::Complete;
    CHECK(completed == 1, "delivered once");
  }
  {  // a corrupt reconstruction is reported, and the stream held for a while
    const Encoder c(noise(1000, 2), 100);
    auto forged = [&](uint32_t s) { return c.frame(s).replace(protocol.size() + 1, 16, "0123456789ABCDEF"); };
    Receiver rx;
    Pushed r;
    uint32_t s = 1;
    while ((r = rx.push(forged(s++), 0)).status == Pushed::Progress) {}
    CHECK(r.status == Pushed::Corrupt && r.container.empty(), "corrupt: reported without bytes");
    CHECK(rx.push(forged(1000), 4000).status == Pushed::Ignored, "corrupt: held");
    CHECK(rx.push(forged(1001), 6000).status == Pushed::Progress, "corrupt: may be retried");
  }
  {  // hold()
    Receiver rx;
    rx.push(e.frame(1), 0);
    rx.hold(e.id, 60000);
    CHECK(rx.push(e.frame(2), 100).status == Pushed::Ignored, "held stream ignored");
    CHECK(rx.push(e.frame(2), 60001).status == Pushed::Progress, "held stream taken again");
  }
  {  // shuffled, with 30% lost
    const Bytes c = noise(9000, 3);
    const Encoder x(c, 200);
    std::mt19937 g(4);
    std::vector<uint32_t> seeds;
    for (uint32_t s = 1; s <= 150; s++)
      if (g() % 10 >= 3) seeds.push_back(s);
    std::shuffle(seeds.begin(), seeds.end(), g);
    Receiver rx;
    Pushed r;
    for (uint32_t s : seeds)
      if ((r = rx.push(x.frame(s), 0)).status == Pushed::Complete) break;
    CHECK(r.status == Pushed::Complete && r.container == c, "shuffled and lossy round trip");
  }
  for (uint32_t n : {8u, 40u, 150u}) {  // about n + 2 symbols are needed
    std::mt19937 g(n);
    const int trials = 200;
    double total = 0;
    for (int t = 0; t < trials; t++) {
      Decoder d(n, n * 16);
      uint32_t s = g(), used = 1;
      while (!d.add(s++, Bytes(16, 0))) used++;
      total += used;
    }
    CHECK(total / trials < n + 3, "decoding overhead at n=" + std::to_string(n));
  }
}

int main(int argc, char **argv) {
  if (argc < 2) { std::fprintf(stderr, "no vectors file\n"); return 2; }
  for (int i = 1; i < argc; i++) runFile(argv[i]);
  adverse();
  adverseContainers();
  adverseQr();

  // One block: whatever number a still code starts from, that single code delivers the content.
  {
    const Bytes c(85, 7);
    const Encoder e(c, 700);
    bool all = e.n == 1;
    for (uint32_t s : {0u, 1u, 2u, 3u, 4u, 1000u, 0x7fffffffu, 0xffffffffu}) {
      Receiver rx;
      all = all && rx.push(e.frame(e.useful(s)), 0).status == Pushed::Complete;
    }
    CHECK(all, "single code: delivers on its own");
  }

  // Deferred reassembly: Ready first, then take() and assemble().
  {
    std::mt19937 g(3);
    Bytes c(5000);
    for (auto &x : c) x = uint8_t(g());
    Encoder e(c, 300);
    Receiver deferred(8, true);
    Pushed r;
    uint32_t s = 1;
    while ((r = deferred.push(e.frame(s), 0)).status == Pushed::Progress) s++;
    CHECK(r.status == Pushed::Ready && r.container.empty(), "deferred: reported ready without reassembling");
    CHECK(deferred.push(e.frame(s + 1), 0).status == Pushed::Ignored, "deferred: no frames taken once ready");
    auto d = deferred.take(r.id);
    CHECK(d.has_value() && !deferred.take(r.id), "deferred: taken exactly once");
    CHECK(d && Receiver::assemble(r.id, *d).container == c, "deferred: reassembles the container");
  }

  // 4 MiB of noise at 1,200 bytes per block, about 3,500 blocks: encode and decode.
  std::mt19937 gen(7);
  Bytes big(MAX_LEN);
  for (auto &x : big) x = uint8_t(gen());
  const auto t0 = std::chrono::steady_clock::now();
  Encoder e(big, 1200);
  Decoder d(e.n, e.len);
  uint32_t seed = 1;
  while (!d.add(seed, parseFrame(e.frame(seed))->data)) seed++;
  const bool same = d.solve() == big;
  const double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
  CHECK(same, "4 MiB round trip");
  std::printf("%d containers; %d cases, %d frames, %d feeds; n=%u: encode + decode %.2f s, %u symbols\n", containers, cases, frames, feeds, e.n, secs, seed);
  if (failures) std::fprintf(stderr, "%d failures\n", failures);
  return failures ? 1 : 0;
}
