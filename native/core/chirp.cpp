// The greeting as sound: see chirp.hpp. A translation of app/test/helpers/chirp.ts, which is the reference it is checked against: the same
// constants, the same arithmetic (in double, with the samples kept as float, as the reference keeps them in Float32Array) and the same
// order of tries, so that the two read the same recordings the same way.
#include "chirp.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

namespace steganoscope {

namespace {

constexpr double FIRST = 17600, STEP = 100, SYMBOL = 0.08, CHIRP = 0.06, LEVEL = 0.8;
constexpr int TONES = 16;
constexpr double CHIRP_BASE = 17500, CHIRP_SPAN = 2100;
constexpr double GATE_TONES[4] = {17700, 18300, 18900, 19500};
constexpr double POWER_RATIO = 8, MIN_SCORE = 0.15;
constexpr int MAX_ATTEMPTS = 60;
constexpr double PI = 3.14159265358979323846;

size_t payloadOf(const Shape &sh) { return sh.data + 2; }  // the data and its check
size_t symbolsOf(const Shape &sh) { return sh.nonce * 2 + payloadOf(sh) * 2; }
size_t streamOf(const Shape &sh) { return payloadOf(sh) + payloadOf(sh) * 2 * (TONES - 1); }  // bytes of mask, then fifteen for each tone shuffle

uint32_t crc16(const uint8_t *bytes, size_t n) {
  uint32_t c = 0xffff;
  for (size_t k = 0; k < n; k++) {
    c ^= uint32_t(bytes[k]) << 8;
    for (int i = 0; i < 8; i++) c = (c & 0x8000) ? (c << 1) ^ 0x1021 : c << 1;
    c &= 0xffff;
  }
  return c;
}

bool carries(double rate) { return std::isfinite(rate) && rate >= MIN_RATE && rate <= MAX_RATE; }
double hann(double i, double n) { return 0.5 * (1 - std::cos((2 * PI * (i + 0.5)) / n)); }
size_t round(double v) { return size_t(std::floor(v + 0.5)); }

struct Sweep {
  bool up;
  double from;
};
Sweep sweepOf(const Hush &hush, uint32_t minute, const Bytes &label) {
  const Bytes h = hush(minute, label, 2);
  if (h.size() < 2) throw std::runtime_error("the keyed stream is too short");
  return {(h[0] & 1) == 1, CHIRP_BASE + (h[1] % 3) * 200.0};
}
std::vector<float> chirpSamples(const Sweep &s, double rate, double shift = 0, double scale = 1, double level = ULTRA_LEVEL) {
  const size_t n = round(rate * CHIRP);
  const double T = double(n) / rate, from = s.from - shift, a = s.up ? from : from + CHIRP_SPAN, b = s.up ? from + CHIRP_SPAN : from;
  std::vector<float> out(n);
  for (size_t i = 0; i < n; i++) {
    const double t = double(i) / rate;
    out[i] = float(std::sin(2 * PI * (a * t + ((b - a) * t * t) / (2 * T))) * hann(double(i), double(n)) * level * scale);
  }
  return out;
}

// The tone each symbol is sent on: shuffled, symbol by symbol, by the keyed stream.
std::vector<int> shuffle(const Bytes &stream, size_t symbol, const Shape &sh) {
  std::vector<int> p(TONES);
  for (int i = 0; i < TONES; i++) p[size_t(i)] = i;
  const size_t base = payloadOf(sh) + symbol * (TONES - 1);
  for (int i = TONES - 1, k = 0; i > 0; i--, k++) std::swap(p[size_t(i)], p[stream[base + size_t(k)] % size_t(i + 1)]);
  return p;
}
Bytes streamFor(const Hush &hush, uint32_t minute, const Bytes &nonce, const Shape &sh) {
  Bytes key = sh.label;
  key.insert(key.end(), nonce.begin(), nonce.end());
  const size_t n = streamOf(sh);
  Bytes s = hush(minute, sh.label.empty() ? nonce : key, n);
  if (s.size() < n) throw std::runtime_error("the keyed stream is too short");
  return s;
}

std::vector<float> make(const Shape &sh, const Bytes &data, uint32_t minute, const Bytes &nonce, const Hush &hush, double rate, double shift, double scale, Tune tune) {
  if (data.size() != sh.data) throw std::runtime_error("a frame of this kind carries " + std::to_string(sh.data) + " bytes");
  if (nonce.size() != sh.nonce) throw std::runtime_error("a nonce is " + std::to_string(sh.nonce) + " bytes");
  if (!carries(rate)) throw std::runtime_error("this sample rate (" + std::to_string(int(rate)) + " Hz) cannot carry the band");
  if (!std::isfinite(tune.drop) || tune.drop < 0 || tune.drop > MAX_DROP) throw std::runtime_error("a band is lowered by 0 to 8000 Hz");
  const double lower = shift + tune.drop;
  const double level = (shift != 0 ? LEVEL : std::min(1.0, std::max(0.0, std::isfinite(tune.level) ? tune.level : 0.0))) * scale;
  const Bytes s = streamFor(hush, minute, nonce, sh);
  const size_t P = payloadOf(sh), SYMBOLS = symbolsOf(sh), plain = sh.nonce * 2;
  Bytes bytes(P);
  std::copy(data.begin(), data.end(), bytes.begin());
  const uint32_t crc = crc16(data.data(), sh.data);
  bytes[sh.data] = uint8_t(crc >> 8);
  bytes[sh.data + 1] = uint8_t(crc & 255);
  std::vector<int> nibbles;
  for (const uint8_t b : nonce) { nibbles.push_back(b >> 4); nibbles.push_back(b & 15); }
  for (size_t i = 0; i < P; i++) {
    const int m = bytes[i] ^ s[i];
    nibbles.push_back(m >> 4);
    nibbles.push_back(m & 15);
  }
  const std::vector<float> sweep = chirpSamples(sweepOf(hush, minute, sh.label), rate, lower, 1, level);
  const size_t n = round(rate * SYMBOL);
  std::vector<float> out(sweep.size() + SYMBOLS * n);
  std::copy(sweep.begin(), sweep.end(), out.begin());
  for (size_t k = 0; k < SYMBOLS; k++) {
    // the nonce goes out as it is, since the reader has nothing to undo it with; the rest, shuffled
    const int tone = k < plain ? nibbles[k] : shuffle(s, k - plain, sh)[size_t(nibbles[k])];
    const double f = FIRST + tone * STEP - lower;
    for (size_t i = 0; i < n; i++) out[sweep.size() + k * n + i] = float(std::sin((2 * PI * f * double(i)) / rate) * std::pow(hann(double(i), double(n)), 0.25) * level);
  }
  return out;
}

// One band of one recording.
std::vector<Found> readBand(const float *pcm, size_t count, double rate, const std::vector<uint32_t> &minutes, const std::vector<Hush> &hushes,
                            const std::vector<Shape> &shapes, double drop) {
  if (!carries(rate) || hushes.empty() || minutes.empty() || shapes.empty()) return {};
  const size_t keep = size_t(std::floor(MAX_SECONDS * rate));
  const float *x0 = count > keep ? pcm + (count - keep) : pcm;
  const size_t length = std::min(count, keep);
  const size_t chirpN = round(rate * CHIRP), symN = round(rate * SYMBOL);
  auto frameOf = [&](const Shape &sh) { return chirpN + symbolsOf(sh) * symN; };
  size_t shortest = frameOf(shapes[0]), longest = symbolsOf(shapes[0]);
  for (const Shape &sh : shapes) { shortest = std::min(shortest, frameOf(sh)); longest = std::max(longest, symbolsOf(sh)); }
  if (length < shortest) return {};

  // What was heard, without what is far below the band: twice differenced, so a hum or a voice cannot bury a greeting.
  std::vector<float> x(length, 0.f);
  for (size_t i = 2; i < length; i++) x[i] = float(double(x0[i]) - 2 * double(x0[i - 1]) + double(x0[i - 2]));

  // How loud the band is, every 10 ms.
  const size_t hop = round(rate * 0.01), win = hop;
  const size_t hops = length >= win ? (length - win) / hop : 0;
  std::vector<std::vector<float>> gcos(4, std::vector<float>(win)), gsin(4, std::vector<float>(win));
  for (int t = 0; t < 4; t++) {
    const double f = GATE_TONES[t] - drop;
    for (size_t i = 0; i < win; i++) {
      gcos[size_t(t)][i] = float(std::cos((2 * PI * f * double(i)) / rate));
      gsin[size_t(t)][i] = float(std::sin((2 * PI * f * double(i)) / rate));
    }
  }
  std::vector<double> env(hops);
  for (size_t j = 0; j < hops; j++) {
    const size_t at = j * hop;
    double e = 0;
    for (int t = 0; t < 4; t++) {
      double re = 0, im = 0;
      const float *c = gcos[size_t(t)].data(), *s = gsin[size_t(t)].data();
      for (size_t i = 0; i < win; i++) {
        const double v = double(x0[at + i]);
        re += v * double(c[i]);
        im += v * double(s[i]);
      }
      e += re * re + im * im;
    }
    env[j] = e;
  }
  double floorLevel = 0;
  if (!env.empty()) {
    std::vector<double> sorted = env;
    std::sort(sorted.begin(), sorted.end());
    floorLevel = sorted[size_t(std::floor(double(env.size()) * 0.2))];
  }
  const double gate = std::max(floorLevel * POWER_RATIO, 1e-9);

  // The sweeps of every shape, minute and key that may be on the air, once each.
  struct Try { size_t hush; uint32_t minute; size_t shape; };
  struct Pick { bool up; double from; std::vector<float> sweep; double norm; std::vector<Try> tries; };
  std::vector<Pick> picks;
  for (size_t hi = 0; hi < hushes.size(); hi++)
    for (const uint32_t minute : minutes)
      for (size_t si = 0; si < shapes.size(); si++) {
        const Sweep s = sweepOf(hushes[hi], minute, shapes[si].label);
        Pick *p = nullptr;
        for (Pick &q : picks) if (q.up == s.up && q.from == s.from) { p = &q; break; }
        if (!p) {
          picks.push_back({s.up, s.from, chirpSamples(s, rate, drop), 0, {}});
          p = &picks.back();
          double norm = 0;
          for (const float v : p->sweep) norm += double(v) * double(v);
          p->norm = std::sqrt(norm);
        }
        p->tries.push_back({hi, minute, si});
      }

  // How well a sweep fits the recording at `o`, from 0 to 1.
  auto fit = [&](const Pick &p, size_t o) {
    double c = 0, e = 0;
    for (size_t i = 0; i < chirpN; i++) {
      const double v = double(x[o + i]);
      c += v * double(p.sweep[i]);
      e += v * v;
    }
    return e > 0 ? std::fabs(c) / (std::sqrt(e) * p.norm * 3.4) : 0.0;  // 3.4: what two differences do to a tone up here
  };
  std::vector<std::vector<float>> tones(TONES), toneSin(TONES);
  const size_t m0 = size_t(std::floor(double(symN) * 0.2)), m1 = size_t(std::floor(double(symN) * 0.8));
  for (int v = 0; v < TONES; v++) {
    const double w = (2 * PI * (FIRST + v * STEP - drop)) / rate;
    tones[size_t(v)].resize(m1 - m0);
    toneSin[size_t(v)].resize(m1 - m0);
    for (size_t i = 0; i < m1 - m0; i++) {
      const double h = hann(double(i), double(m1 - m0));
      tones[size_t(v)][i] = float(std::cos(w * double(m0 + i)) * h);
      toneSin[size_t(v)][i] = float(std::sin(w * double(m0 + i)) * h);
    }
  }

  std::vector<Found> found;
  size_t j = 0;
  for (int attempts = 0; attempts < MAX_ATTEMPTS && j < env.size(); attempts++) {
    while (j < env.size() && env[j] <= gate) j++;
    if (j >= env.size()) break;
    // The sweep begins a little before the band is first loud.
    const long lo = std::max(0L, (long(j) - 3) * long(hop)), hi = std::min(long(length) - long(shortest), (long(j) + 10) * long(hop));
    size_t next = j + 25;
    if (hi >= lo) {
      struct Scored { const Pick *p; long at; double score; };
      std::vector<Scored> scored;
      for (const Pick &p : picks) {
        double best = 0;
        long at = lo;
        for (long o = lo; o <= hi; o += 8) {
          const double s = fit(p, size_t(o));
          if (s > best) { best = s; at = o; }
        }
        long refined = at;
        for (long o = std::max(lo, at - 8); o <= std::min(hi, at + 8); o++) {
          const double s = fit(p, size_t(o));
          if (s > best) { best = s; refined = o; }
        }
        if (best >= MIN_SCORE) scored.push_back({&p, refined, best});
      }
      std::stable_sort(scored.begin(), scored.end(), [](const Scored &a, const Scored &b) { return a.score > b.score; });
      for (const Scored &sc : scored) {
        const size_t start = size_t(sc.at) + chirpN;
        // The symbols are read once for the longest frame that fits, and each shape takes the first of them it needs.
        std::vector<int> read;
        std::vector<double> db;
        auto readTo = [&](size_t upTo) {
          for (size_t k = read.size(); k < upTo; k++) {
            const size_t base = start + k * symN + m0;
            double top = -1;
            int pick = 0;
            double powers[TONES];
            for (int v = 0; v < TONES; v++) {
              double re = 0, im = 0;
              const float *c = tones[size_t(v)].data(), *s = toneSin[size_t(v)].data();
              for (size_t i = 0; i < m1 - m0; i++) {
                const double y = double(x[base + i]);
                re += y * double(c[i]);
                im += y * double(s[i]);
              }
              const double power = re * re + im * im;
              powers[v] = power;
              if (power > top) { top = power; pick = v; }
            }
            read.push_back(pick);
            std::vector<double> rest;
            for (int v = 0; v < TONES; v++) if (v != pick) rest.push_back(powers[v]);
            std::sort(rest.begin(), rest.end());
            db.push_back(10 * std::log10(std::max(top, 1e-30) / std::max(rest[rest.size() >> 1], 1e-30)));
          }
        };
        bool got = false;
        size_t took = 0;
        for (const Try &t : sc.p->tries) {
          const Shape &sh = shapes[t.shape];
          const size_t n = symbolsOf(sh);
          if (start + n * symN > length || n > longest) continue;
          readTo(n);
          Bytes nonce(sh.nonce);
          for (size_t i = 0; i < sh.nonce; i++) nonce[i] = uint8_t((read[2 * i] << 4) | read[2 * i + 1]);
          const Bytes s = streamFor(hushes[t.hush], t.minute, nonce, sh);
          const size_t P = payloadOf(sh);
          Bytes bytes(P);
          std::vector<int> nib;
          for (size_t k = sh.nonce * 2; k < n; k++) {
            const std::vector<int> perm = shuffle(s, k - sh.nonce * 2, sh);
            nib.push_back(int(std::find(perm.begin(), perm.end(), read[k]) - perm.begin()));
          }
          for (size_t i = 0; i < P; i++) bytes[i] = uint8_t(((nib[2 * i] << 4) | nib[2 * i + 1]) ^ s[i]);
          if (crc16(bytes.data(), sh.data) == ((uint32_t(bytes[sh.data]) << 8) | bytes[sh.data + 1])) {
            double sum = 0;
            for (size_t i = 0; i < n; i++) sum += db[i];
            Found f{t.shape, Bytes(bytes.begin(), bytes.begin() + long(sh.data)), std::min(60.0, std::max(0.0, sum / double(n))), t.minute, nonce, t.hush, drop};
            bool again = false;
            for (const Found &g : found) if (g.shape == f.shape && g.data == f.data && g.nonce == f.nonce) again = true;
            if (!again) found.push_back(f);
            took = frameOf(sh);
            got = true;
            break;
          }
        }
        if (got) {
          next = (size_t(sc.at) + took) / hop;  // past this frame
          break;
        }
      }
    }
    j = next;
  }
  return found;
}

}  // namespace

std::vector<float> chirpMake(const Shape &shape, const Bytes &data, uint32_t minute, const Bytes &nonce, const Hush &hush, double rate, Tune tune) {
  return make(shape, data, minute, nonce, hush, rate, 0, 1, tune);
}

std::vector<float> chirpReplay(const Shape &shape, const Bytes &data, uint32_t minute, const Bytes &nonce, const Hush &hush, double rate, double gain) {
  return make(shape, data, minute, nonce, hush, rate, REPLAY_SHIFT, std::isfinite(gain) ? std::min(1.0, std::max(0.0, gain)) : 0.0, Tune{});
}

std::vector<Found> chirpRead(const float *pcm, size_t count, double rate, const std::vector<uint32_t> &minutes, const std::vector<Hush> &hushes,
                             const std::vector<Shape> &shapes, const std::vector<double> &drops) {
  std::vector<Found> all;
  for (const double d : drops) {
    if (!std::isfinite(d) || d < 0 || d > MAX_DROP) continue;
    const std::vector<Found> band = readBand(pcm, count, rate, minutes, hushes, shapes, d);
    all.insert(all.end(), band.begin(), band.end());
  }
  return all;
}

}  // namespace steganoscope
