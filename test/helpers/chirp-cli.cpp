// A small command line over native/core/chirp.hpp, so that test/chirp-core.test.mjs can check it against the reference in
// app/test/helpers/chirp.ts: each reads what the other made. The keyed stream is a stand-in both sides compute the same way.
//   make <shape> <hexdata> <minute> <hexnonce> <rate> <drop> <level> <out>   writes float32 samples
//   replay <shape> <hexdata> <minute> <hexnonce> <rate> <gain> <out>
//   read <in> <rate> <minutes,> <drops,>                                      prints one line per frame found
// shape 0 is the greeting, 1 a frame of another kind (label "fb", 2-byte nonce, 5 bytes).
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <sstream>
#include <string>

#include "chirp.hpp"

using namespace steganoscope;

static Bytes unhex(const std::string &s) {
  Bytes out;
  if (s == "-") return out;
  for (size_t i = 0; i + 1 < s.size(); i += 2) out.push_back(uint8_t(std::stoi(s.substr(i, 2), nullptr, 16)));
  return out;
}
static std::string hex(const Bytes &b) {
  static const char *d = "0123456789abcdef";
  std::string s;
  for (uint8_t x : b) { s += d[x >> 4]; s += d[x & 15]; }
  return s.empty() ? "-" : s;
}
static Bytes stand(uint32_t minute, const Bytes &nonce, size_t n) {
  uint32_t h = 2166136261u;
  h = (h ^ minute) * 16777619u;
  for (uint8_t b : nonce) h = (h ^ b) * 16777619u;
  Bytes out(n);
  for (size_t i = 0; i < n; i++) {
    uint32_t g = (h ^ uint32_t(i)) * 16777619u;
    g ^= g >> 15; g *= 2246822519u; g ^= g >> 13;
    out[i] = uint8_t(g & 255);
  }
  return out;
}
static const Shape FB{{'f', 'b'}, 2, 5};
static const Shape &shapeOf(const std::string &s) { return s == "1" ? FB : GREETING; }
static std::vector<double> numbers(const std::string &s) {
  std::vector<double> v;
  std::stringstream in(s);
  for (std::string t; std::getline(in, t, ',');) if (!t.empty()) v.push_back(std::stod(t));
  return v;
}

int main(int argc, char **argv) {
  try {
    const std::string cmd = argc > 1 ? argv[1] : "";
    if ((cmd == "make" && argc == 10) || (cmd == "replay" && argc == 9)) {
      const bool make = cmd == "make";
      const std::string shapeName = argv[2];  // named, so that the reference does not look like one to a temporary (GCC 15)
      const Shape &sh = shapeOf(shapeName);
      const Bytes data = unhex(argv[3]), nonce = unhex(argv[5]);
      const uint32_t minute = uint32_t(std::stoul(argv[4]));
      const double rate = std::stod(argv[6]);
      const std::vector<float> pcm = make ? chirpMake(sh, data, minute, nonce, stand, rate, Tune{std::stod(argv[7]), std::stod(argv[8])})
                                          : chirpReplay(sh, data, minute, nonce, stand, rate, std::stod(argv[7]));
      FILE *f = fopen(argv[make ? 9 : 8], "wb");
      if (!f) return 2;
      fwrite(pcm.data(), sizeof(float), pcm.size(), f);
      fclose(f);
      return 0;
    }
    if (cmd == "read" && argc == 6) {
      FILE *f = fopen(argv[2], "rb");
      if (!f) return 2;
      std::vector<float> pcm;
      float x[4096];
      for (size_t n; (n = fread(x, sizeof(float), 4096, f)) > 0;) pcm.insert(pcm.end(), x, x + n);
      fclose(f);
      std::vector<uint32_t> minutes;
      for (double m : numbers(argv[4])) minutes.push_back(uint32_t(m));
      for (const Found &r : chirpRead(pcm.data(), pcm.size(), std::stod(argv[3]), minutes, {stand}, {GREETING, FB}, numbers(argv[5])))
        printf("%zu %s %.4f %u %s %zu %g\n", r.shape, hex(r.data).c_str(), r.level, r.minute, hex(r.nonce).c_str(), r.hush, r.drop);
      return 0;
    }
    fprintf(stderr, "usage: see the top of this file\n");
    return 2;
  } catch (const std::exception &e) {
    fprintf(stderr, "%s\n", e.what());
    return 1;
  }
}
