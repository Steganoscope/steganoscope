// Measures how long a broadcast takes to arrive when the camera misses codes, for different settings
// of the sender. It sends and receives real codes (Sender, StreamReceiver); only the camera is modelled.
// Output is CSV: one row per setting and loss, with the completion time of many trials in seconds
// (mean, median, 90th and 99th percentile) and the mean wait for the last unit to arrive.
// Usage: bench <spare|tail|burst|schedule|audio|pieces|preroll|continuity|rungs|tune|speed> [trials]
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
  double seconds = 2;  // sound: how long a piece plays
  uint32_t rungs = 1;  // sound: renditions of the whole clip, one after another in `segments`, the lowest first
  std::vector<uint32_t> order;  // the order the sender follows (empty: each segment once, in turn)
};

Bytes noise(size_t n, uint32_t seed) {
  std::mt19937 g(seed);
  Bytes b(n);
  for (auto &x : b) x = uint8_t(g());
  return b;
}

// A picture of `pieces` strips of about `piece` bytes; the last holds `last` bytes.
Content picture(const std::string &name, uint32_t pieces, uint32_t piece, uint32_t last) {
  Content c{name, Header{"photo.webp", "image/webp", 0, 1600, 1200}, {}};
  for (uint32_t i = 0; i < pieces; i++) c.segments.push_back(noise(i + 1 == pieces ? last : piece, 100 + i));
  return c;
}

// Sound of `pieces` pieces of `seconds` each, at 32 kbit/s.
Content sound(const std::string &name, uint32_t pieces, double seconds, double bytes = 4000) {
  Content c{name, Header{"voice.aac", "audio/aac"}, {}, seconds};
  for (uint32_t i = 0; i < pieces; i++) c.segments.push_back(noise(uint32_t(bytes * seconds), 200 + i));
  return c;
}

// Sound of `pieces` pieces of 1.024 seconds in rungs of the given kbit/s (the frame headers add a tenth), the lowest first,
// sent in time order with rung i going round `times[i]` times in a loop, each round spread evenly over it (the schedule
// of app/src/lib/soundrungs.ts).
Content ladderSound(const std::string &name, uint32_t pieces, const std::vector<int> &kbps, const std::vector<uint32_t> &times) {
  Content c{name, Header{"voice.aac", "audio/aac"}, {}, 1.024};
  c.header.levels = "kbps:";
  c.rungs = uint32_t(kbps.size());
  struct Entry { double at; uint32_t rung, segment; };
  std::vector<Entry> entries;
  for (uint32_t r = 0; r < kbps.size(); r++) {
    c.header.levels += (r ? "," : "") + std::to_string(kbps[r]);
    for (uint32_t i = 0; i < pieces; i++) c.segments.push_back(noise(uint32_t(kbps[r] * 125 * 1.024 * 1.1), 300 + r * 1000 + i));
    const uint32_t count = pieces * times[r];
    for (uint32_t e = 0; e < count; e++) entries.push_back({(e + 0.5) / count, r, r * pieces + e % pieces});
  }
  std::stable_sort(entries.begin(), entries.end(), [](const Entry &a, const Entry &b) { return a.at < b.at || (a.at == b.at && a.rung < b.rung); });
  for (const Entry &e : entries) c.order.push_back(e.segment);
  return c;
}

struct Setting {
  std::string name;
  uint32_t repair = REPAIR, density = 700;
  double rate = 15;  // codes shown per second
  uint32_t lead = 1;  // sound: pieces that must have arrived before it starts
  int spread = -1;  // 1 spreads the spare over the whole round, 0 slips it into the next group, -1 leaves it as the sender chooses
  double patience = 1;  // sound: how many piece lengths a missing piece is waited for before it is left out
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
  double silence, skipped;  // the same, but waiting for a missing piece no longer than it lasts and then going on: silence and pieces left out
};

uint32_t piece_of(uint32_t at, uint32_t i, uint32_t pieces) { return (at + i) % pieces; }

// What the receiver got of a trial: when each piece was opened, when every unit was, and when it was all in.
struct Received {
  std::map<uint32_t, double> opened;
  std::vector<double> done;
  double end = 0;
};

Received receive(const Content &c, const Setting &s, const Camera &camera, uint32_t index) {
  TransferId id{};
  id[0] = uint8_t(index);
  id[1] = uint8_t(index >> 8);
  Sender tx(id, c.header, c.segments, nullptr, s.repair, c.order);
  if (s.spread >= 0) tx.spread(s.spread != 0);
  StreamReceiver rx({});
  const auto lost = camera(index);
  // Join at a random point of the loop, as a person does.
  std::mt19937 g(index * 31u + 5);
  for (uint32_t skip = g() % 400; skip > 0; skip--) tx.next(s.density);
  Received r;
  int n = 0;
  while (!rx.complete() && n < 30000) {
    const std::string code = tx.next(s.density);
    const double seconds = n++ / s.rate;
    if (lost(n, seconds)) continue;
    const Arrived a = rx.push(code, seconds * 1000);
    if (a.status == Arrived::Opened) {
      r.done.push_back(seconds);
      if (a.unit > 0) r.opened[a.unit - 1] = seconds;
    }
  }
  r.end = n / s.rate;
  return r;
}

Result trial(const Content &c, const Setting &s, const Camera &camera, uint32_t index) {
  Received got = receive(c, s, camera, index);
  auto &done = got.done;
  auto &opened = got.opened;
  const double end = got.end;
  std::sort(done.begin(), done.end());
  const double last = done.empty() ? end : done.back(), before = done.size() > 1 ? done[done.size() - 2] : 0;
  // Sound: pieces of two seconds, from the first to arrive, in order, round to the start.
  double stall = 0, silence = 0, skipped = 0;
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
      clock += c.seconds;
    }
    // Every piece keeps its place in time: one that is late is waited for as long as it lasts, then left for the next round.
    std::vector<double> times;
    for (const auto &[unit, when] : opened) times.push_back(when);
    std::sort(times.begin(), times.end());
    clock = times[std::min<size_t>(s.lead, times.size()) - 1];
    silence = clock;
    for (uint32_t i = 0; i < pieces; i++) {
      const double has = opened.count(piece_of(at, i, pieces)) ? opened[piece_of(at, i, pieces)] : end;
      if (has > clock + s.patience * c.seconds) {
        silence += s.patience * c.seconds, clock += s.patience * c.seconds, skipped++;
        continue;
      }
      if (has > clock) silence += has - clock, clock = has;
      clock += c.seconds;
    }
  }
  return {end, last - before, stall, silence, skipped};
}

double quantile(std::vector<double> v, double q) {
  std::sort(v.begin(), v.end());
  return v[size_t(q * (v.size() - 1))];
}

void row(const Content &c, const Setting &s, const std::string &model, double loss, const Camera &camera, uint32_t trials) {
  std::vector<std::future<Result>> jobs;
  for (uint32_t i = 0; i < trials; i++) jobs.push_back(std::async(std::launch::async, [&, i] { return trial(c, s, camera, i); }));
  std::vector<double> t, tail, stall, silence, skipped;
  for (auto &j : jobs) {
    const Result r = j.get();
    t.push_back(r.seconds);
    tail.push_back(r.tail);
    stall.push_back(r.stall);
    silence.push_back(r.silence);
    skipped.push_back(r.skipped);
  }
  double mean = 0, wait = 0;
  for (double x : t) mean += x / t.size();
  for (double x : tail) wait += x / tail.size();
  double stalled = 0;
  for (double x : stall) stalled += x / stall.size();
  double quiet = 0, left = 0;
  for (size_t i = 0; i < silence.size(); i++) quiet += silence[i] / silence.size(), left += skipped[i] / skipped.size();
  std::printf("%s,%s,%s,%.3f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f,%.2f,%.1f\n", c.name.c_str(), s.name.c_str(), model.c_str(), loss, mean, quantile(t, 0.5),
              quantile(t, 0.9), quantile(t, 0.99), wait, stalled, quantile(stall, 0.9), quiet, left, quantile(silence, 0.9));
  std::fflush(stdout);
}

// What a listener got: when sound started, how long it waited for a piece after that, how many times, and when the
// first time round ended.
struct Played {
  double start = 0, stall = 0, total = 0;
  int stalls = 0;
  std::vector<double> share;  // of the pieces played, the share played from each rung
};

// Sound played by the rule of the receiver (app/src/lib/buffering.ts and playorder.ts): from the first piece to arrive,
// in order, never skipping; it starts, and starts again after running dry, only once enough is in hand to keep ahead of
// the pieces still to come at the rate they have been arriving over the last eight seconds.
Played play(const Content &c, const Received &all) {
  const uint32_t n = uint32_t(c.segments.size()) / c.rungs;
  const double ps = c.seconds;
  // A piece is in hand from the first moment any rung has it.
  Received r = all;
  r.opened.clear();
  for (const auto &[segment, when] : all.opened) {
    auto it = r.opened.find(segment % n);
    if (it == r.opened.end() || when < it->second) r.opened[segment % n] = when;
  }
  const auto best = [&](uint32_t piece, double t) {
    for (uint32_t rung = c.rungs; rung-- > 0;) {
      const auto it = all.opened.find(rung * n + piece);
      if (it != all.opened.end() && it->second <= t) return rung;
    }
    return 0u;
  };
  std::vector<double> count(c.rungs, 0);
  std::vector<double> times;
  uint32_t firstPiece = 0;
  double since = 1e9;
  for (const auto &[piece, when] : r.opened) {
    times.push_back(when);
    if (when < since) since = when, firstPiece = piece;
  }
  Played out;
  if (times.empty() || n < 2) return out;
  const auto held = [&](uint32_t piece, double t) {
    const auto it = r.opened.find(piece);
    return it != r.opened.end() && it->second <= t;
  };
  const auto rate = [&](double t) {
    int here = 0;
    for (double w : times) here += w <= t && w > t - 8;
    return here / std::max(t - std::max(t - 8, since), 1.0);
  };
  const auto enough = [&](uint32_t from, uint32_t remaining, double t) {
    uint32_t run = 0;
    while (run < n && held((from + run) % n, t)) run++;
    if (run >= remaining) return true;
    const double lead = remaining * std::max(0.0, 1 - rate(t) * ps);
    return run >= std::max<uint32_t>(uint32_t(std::ceil(lead)), 1) + 1;
  };
  int queued = -1;
  uint32_t played = 0;
  double until = 0;
  bool dryBefore = false, started = false;
  const double step = 0.1, horizon = r.end + n * ps + 120;
  for (double t = since; t < horizon; t += step) {
    const bool dry = t >= until;
    if (until - t < ps + 1e-9 && played < n) {
      const uint32_t next = queued < 0 ? firstPiece : uint32_t(queued + 1) % n;
      if (held(next, t) && (!dry || enough(next, n - played, t))) {
        if (!started) started = true, out.start = t - since;
        until = std::max(t, until) + ps;
        queued = int(next);
        played++;
        count[best(next, t)]++;
      }
    }
    if (started && t >= until) {
      out.stall += step;
      if (!dryBefore) out.stalls++;
    }
    dryBefore = started && t >= until;
    if (played >= n && t >= until) { out.total = t - since; break; }
  }
  if (out.total == 0) out.total = horizon - since;
  for (double x : count) out.share.push_back(played ? x / played : 0);
  return out;
}

void continuity(const Content &c, const Setting &s, const std::string &model, double loss, const Camera &camera, uint32_t trials) {
  std::vector<std::future<Played>> jobs;
  for (uint32_t i = 0; i < trials; i++) jobs.push_back(std::async(std::launch::async, [&, i] { return play(c, receive(c, s, camera, i)); }));
  std::vector<double> start, stall, total, stalls, share(c.rungs, 0);
  for (auto &j : jobs) {
    const Played p = j.get();
    start.push_back(p.start), stall.push_back(p.stall), total.push_back(p.total), stalls.push_back(p.stalls);
    for (size_t i = 0; i < p.share.size() && i < share.size(); i++) share[i] += p.share[i] / trials;
  }
  const auto mean = [](const std::vector<double> &v) { double m = 0; for (double x : v) m += x / v.size(); return m; };
  std::printf("%s,%s,%s,%.2f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f", c.name.c_str(), s.name.c_str(), model.c_str(), loss, mean(start), quantile(start, 0.9), mean(stall),
              quantile(stall, 0.9), mean(stalls), mean(total));
  if (c.rungs > 1)
    for (double x : share) std::printf(",%.2f", x);
  std::printf("\n");
  std::fflush(stdout);
}

}  // namespace

int main(int argc, char **argv) {
  const std::string mode = argc > 1 ? argv[1] : "spare";
  const uint32_t trials = argc > 2 ? uint32_t(std::atoi(argv[2])) : 200;
  if (mode == "continuity" || mode == "tune" || mode == "rungs") std::printf("content,setting,model,loss,start_mean_s,start_p90_s,wait_mean_s,wait_p90_s,waits_mean,first_round_s\n");
  else std::printf("content,setting,model,loss,mean_s,median_s,p90_s,p99_s,last_unit_wait_s,stall_mean_s,stall_p90_s,silence_mean_s,skipped_mean,silence_p90_s\n");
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
    const Content voice = sound("voice12s", 6, 2);
    for (const auto &[name, repair, spread] : {std::tuple<const char *, uint32_t, bool>{"lumped80", 80, false}, {"spread80", 80, true},
                                                {"spread40", 40, true}, {"spread25", 25, true}}) {
      for (double p : {0.0, 0.1, 0.2, 0.3}) row(voice, {name, repair, 700, 15, spread}, "independent", p, independent(p), trials);
      for (double outage : {3.0}) row(voice, {name, repair, 700, 15, spread}, "outage3s", 0.2, bursts(0.2, 25, outage), trials);
    }
  } else if (mode == "pieces") {
    // The same twelve seconds of sound cut into pieces of different lengths.
    for (double seconds : {0.5, 1.0, 2.0, 4.0}) {
      const Content voice = sound("voice12s_" + std::to_string(seconds).substr(0, 3) + "s", uint32_t(12 / seconds), seconds);
      for (uint32_t repair : {40u, 80u}) {
        for (double p : {0.0, 0.1, 0.2, 0.3}) row(voice, {"spare" + std::to_string(repair), repair, 700, 15, 1, 0}, "independent", p, independent(p), trials);
        for (double outage : {3.0, 6.0}) row(voice, {"spare" + std::to_string(repair), repair, 700, 15, 1, 0}, "outage" + std::to_string(int(outage)) + "s", 0.2, bursts(0.2, 25, outage), trials);
      }
    }
  } else if (mode == "preroll") {
    // Sound that starts only once a few pieces are in hand, against at once.
    const Content voice = sound("voice12s", 6, 2);
    for (uint32_t lead : {1u, 2u, 3u, 4u})
      for (double p : {0.0, 0.1, 0.2, 0.3}) row(voice, {"lead" + std::to_string(lead), 80, 700, 15, lead, 0}, "independent", p, independent(p), trials);
  } else if (mode == "patience") {
    // How long a missing piece of one-second sound is waited for before its place is left out.
    const Content voice = sound("voice12s_1s", 12, 1);
    for (double patience : {1.0, 2.0, 3.0, 5.0})
      for (double p : {0.0, 0.1, 0.2, 0.3}) {
        row(voice, {"patience" + std::to_string(int(patience)), 80, 700, 15, 1, 0, patience}, "independent", p, independent(p), trials);
      }
    for (double patience : {1.0, 2.0, 3.0, 5.0})
      for (double outage : {3.0, 6.0}) row(voice, {"patience" + std::to_string(int(patience)), 80, 700, 15, 1, 0, patience}, "outage" + std::to_string(int(outage)) + "s", 0.2, bursts(0.2, 25, outage), trials);
  } else if (mode == "revisit") {
    // Sound in pieces of a second: the spare slipped into the next group (now) against spread over the whole round, so that
    // a missed piece comes round again within seconds, at several amounts of spare, for a short and a longer sound.
    for (const Content &voice : {sound("voice12s_1s", 12, 1), sound("voice30s_1s", 30, 1)})
      for (const auto &[name, repair, spread] : {std::tuple<const char *, uint32_t, bool>{"lumped80", 80, false}, {"spread80", 80, true},
                                                  {"spread120", 120, true}, {"spread40", 40, true}}) {
        for (double p : {0.0, 0.1, 0.2, 0.3}) row(voice, {name, repair, 700, 15, 1, spread}, "independent", p, independent(p), trials);
        for (double outage : {3.0, 6.0}) row(voice, {name, repair, 700, 15, 1, spread}, "outage" + std::to_string(int(outage)) + "s", 0.2, bursts(0.2, 25, outage), trials);
      }
  } else if (mode == "bitrate") {
    // Thirty seconds of sound at 32, 24 and 16 kbit/s (about a tenth more with the frame headers), as the camera
    // saw it: 15 codes a second with about 18% lost, and 12 a second with about 4% lost.
    for (const auto &[kbit, bytes] : {std::pair<int, double>{32, 4400}, {24, 3300}, {16, 2200}}) {
      const Content voice = sound("voice30s_" + std::to_string(kbit) + "k", 30, 1, bytes);
      for (const auto &[rate, p] : {std::pair<double, double>{15, 0.0}, {15, 0.18}, {15, 0.3}, {12, 0.04}, {12, 0.15}})
        row(voice, {"rate" + std::to_string(int(rate)), 80, 700, rate}, "independent", p, independent(p), trials);
    }
  } else if (mode == "soundspare") {
    // Thirty-two seconds of sound at 32 kbit/s (4.5 KB a second with the frame headers), with the spare sent for it
    // varied, as the camera saw it: 12 codes a second with about 8% lost, 15 a second with about 19% lost.
    const Content voice = sound("voice32s", 32, 1, 4500);
    for (uint32_t repair : {20u, 40u, 60u, 80u})
      for (const auto &[rate, p] : {std::pair<double, double>{12, 0.08}, {15, 0.19}})
        row(voice, {"spare" + std::to_string(repair), repair, 700, rate}, "independent", p, independent(p), trials);
  } else if (mode == "middle") {
    // Twenty-two seconds of sound at 4.3 KB a second (the size sent in one test), by code size and speed, with
    // the share of codes the camera misses from none to a third.
    const Content voice = sound("voice22s", 22, 1, 4300);
    for (uint32_t density : {840u, 1260u, 2830u})
      for (double rate : {7.0, 8.0, 10.0, 15.0})
        for (double p : {0.0, 0.15, 0.3})
          row(voice, {"d" + std::to_string(density) + "r" + std::to_string(int(rate)), 80, density, rate}, "independent", p, independent(p), trials);
  } else if (mode == "continuity") {
    // Sound played by the receiver's rule, which never skips and waits for a lead when it runs dry: twenty-two seconds at
    // 4.3 KB a second, by spare, at the start settings and around them, as the camera misses a share of codes or an
    // outage of a few seconds comes on top.
    const Content voice = sound("voice22s", 22, 1, 4300);
    for (const auto &[density, rate] : {std::pair<uint32_t, double>{840, 8}, {1260, 8}, {840, 15}})
      for (uint32_t repair : {80u, 60u, 40u, 25u, 10u, 0u}) {
        const Setting setting{"d" + std::to_string(density) + "r" + std::to_string(int(rate)) + "s" + std::to_string(repair), repair, density, rate};
        for (double p : {0.0, 0.15, 0.3}) continuity(voice, setting, "independent", p, independent(p), trials);
        continuity(voice, setting, "outage3s", 0.2, bursts(0.2, 25, 3), trials);
      }
    // The same twenty-two seconds at 16 and 8 kbit/s, which is what a lower rendition of the sound would be.
    for (const auto &[kbit, bytes] : {std::pair<int, double>{16, 2150}, {8, 1075}})
      for (uint32_t repair : {80u, 40u, 10u}) {
        const Content low = sound("voice22s_" + std::to_string(kbit) + "k", 22, 1, bytes);
        const Setting setting{"d840r8s" + std::to_string(repair), repair, 840, 8};
        for (double p : {0.0, 0.15, 0.3}) continuity(low, setting, "independent", p, independent(p), trials);
        continuity(low, setting, "outage3s", 0.2, bursts(0.2, 25, 3), trials);
      }
  } else if (mode == "rungs") {
    // Thirty seconds of sound in rungs of 8, 16 and 32 kbit/s against the one rung of 32, as the camera saw it, at the
    // start settings and around them, with none missed, 15% and 30% missed, and an outage on top: for how often the
    // lowest rung goes round in a loop.
    for (const auto &[density, rate] : {std::pair<uint32_t, double>{840, 8}, {1260, 8}, {840, 12}}) {
      const uint32_t repair = 40;
      const Setting setting{"d" + std::to_string(density) + "r" + std::to_string(int(rate)) + "s" + std::to_string(repair), repair, density, rate};
      for (const auto &[times, tag] : {std::pair<std::vector<uint32_t>, const char *>{{3, 1, 1}, "x3"}, {{4, 1, 1}, "x4"}, {{5, 1, 1}, "x5"}, {{6, 1, 1}, "x6"}, {{6, 2, 1}, "x6x2"}}) {
        const Content voice = ladderSound(std::string("ladder30s_") + tag, 30, {8, 16, 32}, times);
        for (double p : {0.0, 0.15, 0.3}) continuity(voice, setting, "independent", p, independent(p), trials);
        continuity(voice, setting, "outage3s", 0.2, bursts(0.2, 25, 3), trials);
      }
      const Content one = sound("single30s_32k", 30, 1.024, 4510);
      for (double p : {0.0, 0.15, 0.3}) continuity(one, setting, "independent", p, independent(p), trials);
      continuity(one, setting, "outage3s", 0.2, bursts(0.2, 25, 3), trials);
    }
  } else if (mode == "tune") {
    // For each speed and code size, which spare gives sound the least start plus waiting, when the camera takes in about
    // 12 distinct codes a second (so a faster speed loses a share of its codes). Sound of twenty-two seconds at 4.3 KB a second.
    const Content voice = sound("voice22s", 22, 1, 4300);
    for (uint32_t density : {560u, 840u, 1260u, 1890u, 2830u})
      for (double rate : {4.0, 5.0, 6.0, 8.0, 10.0, 12.0, 15.0})
        for (uint32_t repair : {0u, 10u, 25u, 40u, 60u, 80u, 100u}) {
          const double p = std::max(0.02, 1 - 12 / rate);
          continuity(voice, {"d" + std::to_string(density) + "r" + std::to_string(int(rate)) + "s" + std::to_string(repair), repair, density, rate}, "capture12", p, independent(p), trials);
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
