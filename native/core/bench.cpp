// Measures how long a broadcast takes to arrive when the camera misses codes, for different settings
// of the sender. It sends and receives real codes (Sender, StreamReceiver); only the camera is modelled.
// Output is CSV: one row per setting and loss, with the completion time of many trials in seconds
// (mean, median, 90th and 99th percentile) and the mean wait for the last unit to arrive.
// Usage: bench <spare|tail|burst|speed> [trials]
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <functional>
#include <future>
#include <map>
#include <random>
#include <string>
#include <tuple>
#include <vector>

#include "stream.hpp"

using namespace steganoscope;

namespace {

struct Content {
  std::string name;
  Header header;
  std::vector<Bytes> segments;
};

Bytes noise(size_t n, uint32_t seed) {
  std::mt19937 g(seed);
  Bytes b(n);
  for (auto &x : b) x = uint8_t(g());
  return b;
}

// A picture of `pieces` strips of about `piece` bytes; the last holds `last` bytes.
Content picture(const std::string &name, uint32_t pieces, uint32_t piece, uint32_t last) {
  Content c{name, Header{"photo.webp", "image/webp", 0, 1600, 1200, 100}, {}};
  for (uint32_t i = 0; i < pieces; i++) c.segments.push_back(noise(i + 1 == pieces ? last : piece, 100 + i));
  return c;
}

Content sound(const std::string &name, uint32_t pieces, uint32_t piece) {
  Content c{name, Header{"voice.aac", "audio/aac"}, {}};
  for (uint32_t i = 0; i < pieces; i++) c.segments.push_back(noise(piece, 200 + i));
  return c;
}

struct Setting {
  std::string name;
  uint32_t repair = REPAIR, density = 700;
  double rate = 15;  // codes shown per second
  int spread = -1;  // 1 spreads the spare over the whole round, 0 slips it into the next group, -1 leaves it as the sender chooses
};

// Which codes the camera misses: `lost(n, seconds)`.
using Camera = std::function<std::function<bool(int, double)>(uint32_t trial)>;

Camera independent(double p) {
  return [p](uint32_t trial) {
    auto g = std::make_shared<std::mt19937>(trial * 7919u + 1);
    return [p, g](int, double) { return std::uniform_real_distribution<double>(0, 1)(*g) < p; };
  };
}

// Good stretches of `good` seconds on average, each followed by an outage of `outage` seconds on average,
// during which almost nothing is read; a little is missed also in between.
Camera bursts(double p, double good, double outage) {
  return [=](uint32_t trial) {
    auto g = std::make_shared<std::mt19937>(trial * 104729u + 3);
    auto edges = std::make_shared<std::vector<std::pair<double, double>>>();
    double t = std::exponential_distribution<double>(1 / good)(*g);
    while (t < 1000) {
      const double len = std::exponential_distribution<double>(1 / outage)(*g);
      edges->push_back({t, t + len});
      t += len + std::exponential_distribution<double>(1 / good)(*g);
    }
    return [=](int, double s) {
      for (const auto &e : *edges)
        if (s >= e.first && s < e.second) return std::uniform_real_distribution<double>(0, 1)(*g) < 0.95;
      return std::uniform_real_distribution<double>(0, 1)(*g) < p;
    };
  };
}

struct Result {
  double seconds, tail;  // until everything arrived; from the last-but-one unit to the last
  double stall;          // sound played from the first piece that arrived, in order: the time spent waiting for pieces
};

Result trial(const Content &c, const Setting &s, const Camera &camera, uint32_t index) {
  TransferId id{};
  id[0] = uint8_t(index);
  id[1] = uint8_t(index >> 8);
  Sender tx(id, c.header, c.segments, nullptr, s.repair);
  if (s.spread >= 0) tx.spread(s.spread != 0);
  StreamReceiver rx({});
  const auto lost = camera(index);
  // Join at a random point of the loop, as a person does.
  std::mt19937 g(index * 31u + 5);
  for (uint32_t skip = g() % 400; skip > 0; skip--) tx.next(s.density);
  std::vector<double> done;
  std::map<uint32_t, double> opened;
  int n = 0;
  while (!rx.complete() && n < 30000) {
    const std::string code = tx.next(s.density);
    const double seconds = n++ / s.rate;
    if (lost(n, seconds)) continue;
    const Arrived a = rx.push(code, seconds * 1000);
    if (a.status == Arrived::Opened) {
      done.push_back(seconds);
      if (a.unit > 0) opened[a.unit - 1] = seconds;
    }
  }
  const double end = n / s.rate;
  std::sort(done.begin(), done.end());
  const double last = done.empty() ? end : done.back(), before = done.size() > 1 ? done[done.size() - 2] : 0;
  // Sound: pieces of two seconds, from the first to arrive, in order, round to the start.
  double stall = 0;
  const uint32_t pieces = uint32_t(c.segments.size());
  if (!opened.empty() && pieces > 1) {
    uint32_t at = opened.begin()->first;
    double first = 1e9, clock = 0;
    for (const auto &[unit, when] : opened) first = std::min(first, when);
    for (const auto &[unit, when] : opened) if (when == first) at = unit;
    clock = first;
    stall = first;
    for (uint32_t i = 0; i < pieces; i++) {
      const uint32_t piece = (at + i) % pieces;
      const double has = opened.count(piece) ? opened[piece] : end;
      if (has > clock) stall += has - clock, clock = has;
      clock += 2;
    }
  }
  return {end, last - before, stall};
}

double quantile(std::vector<double> v, double q) {
  std::sort(v.begin(), v.end());
  return v[size_t(q * (v.size() - 1))];
}

void row(const Content &c, const Setting &s, const std::string &model, double loss, const Camera &camera, uint32_t trials) {
  std::vector<std::future<Result>> jobs;
  for (uint32_t i = 0; i < trials; i++) jobs.push_back(std::async(std::launch::async, [&, i] { return trial(c, s, camera, i); }));
  std::vector<double> t, tail, stall;
  for (auto &j : jobs) {
    const Result r = j.get();
    t.push_back(r.seconds);
    tail.push_back(r.tail);
    stall.push_back(r.stall);
  }
  double mean = 0, wait = 0;
  for (double x : t) mean += x / t.size();
  for (double x : tail) wait += x / tail.size();
  double stalled = 0;
  for (double x : stall) stalled += x / stall.size();
  std::printf("%s,%s,%s,%.3f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f\n", c.name.c_str(), s.name.c_str(), model.c_str(), loss, mean, quantile(t, 0.5),
              quantile(t, 0.9), quantile(t, 0.99), wait, stalled, quantile(stall, 0.9));
  std::fflush(stdout);
}

}  // namespace

int main(int argc, char **argv) {
  const std::string mode = argc > 1 ? argv[1] : "spare";
  const uint32_t trials = argc > 2 ? uint32_t(std::atoi(argv[2])) : 200;
  std::printf("content,setting,model,loss,mean_s,median_s,p90_s,p99_s,last_unit_wait_s,stall_mean_s,stall_p90_s\n");
  const Content photo = picture("photo250k_tail", 15, 17500, 800), even = picture("photo250k_even", 15, 16800, 16800);
  if (mode == "spare") {
    for (uint32_t repair : {0u, 10u, 20u, 30u, 40u, 60u, 80u, 100u})
      for (double p : {0.0, 0.1, 0.2, 0.3, 0.4}) row(photo, {"spare" + std::to_string(repair), repair}, "independent", p, independent(p), trials);
  } else if (mode == "tail") {
    for (const Content *c : {&photo, &even})
      for (double p : {0.0, 0.1, 0.2, 0.3, 0.4}) row(*c, {"spare40"}, "independent", p, independent(p), trials);
  } else if (mode == "burst") {
    for (double outage : {0.0, 3.0, 8.0, 15.0}) {
      const Camera cam = outage == 0 ? independent(0.2) : bursts(0.2, 25, outage);
      for (uint32_t repair : {20u, 40u, 80u}) row(photo, {"spare" + std::to_string(repair), repair}, "outage" + std::to_string(int(outage)) + "s", 0.2, cam, trials);
    }
  } else if (mode == "schedule") {
    // The spare slipped into the next group (now) against spread over the whole loop, at the same spare and at others.
    for (const Content *c : {&photo, &even}) {
      for (const auto &[name, repair, spread] : {std::tuple<const char *, uint32_t, bool>{"lumped40", 40, false}, {"spread40", 40, true},
                                                  {"spread25", 25, true}, {"spread60", 60, true}}) {
        for (double p : {0.0, 0.1, 0.2, 0.3, 0.4}) row(*c, {name, repair, 700, 15, spread}, "independent", p, independent(p), trials);
        for (double outage : {3.0, 8.0}) row(*c, {name, repair, 700, 15, spread}, "outage" + std::to_string(int(outage)) + "s", 0.2, bursts(0.2, 25, outage), trials);
      }
    }
  } else if (mode == "audio") {
    // Twelve seconds of sound in pieces of two seconds, at 32 kbit/s; the spare of sound is 80 and its groups are short.
    const Content voice = sound("voice12s", 6, 8000);
    for (const auto &[name, repair, spread] : {std::tuple<const char *, uint32_t, bool>{"lumped80", 80, false}, {"spread80", 80, true},
                                                {"spread40", 40, true}, {"spread25", 25, true}}) {
      for (double p : {0.0, 0.1, 0.2, 0.3}) row(voice, {name, repair, 700, 15, spread}, "independent", p, independent(p), trials);
      for (double outage : {3.0}) row(voice, {name, repair, 700, 15, spread}, "outage3s", 0.2, bursts(0.2, 25, outage), trials);
    }
  } else if (mode == "speed") {
    // What the camera takes in: about 12 distinct codes a second, so faster than that only repeats codes.
    for (double rate : {4.0, 6.0, 8.0, 10.0, 12.0, 15.0}) {
      const double p = std::max(0.02, 1 - 12 / rate);
      row(photo, {"rate" + std::to_string(int(rate)), REPAIR, 700, rate}, "capture12", p, independent(p), trials);
    }
  }
  return 0;
}
