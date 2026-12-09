#include "stream.hpp"

#include <algorithm>
#include <cstring>
#include <stdexcept>

namespace steganoscope {

namespace {

uint32_t blocks(uint32_t len) { return (len + SYMBOL - 1) / SYMBOL; }

// Reads 1..maxDigits ASCII digits followed by '/', advancing `p`.
std::optional<uint64_t> number(std::string_view s, size_t &p, size_t maxDigits) {
  uint64_t v = 0;
  const size_t start = p;
  while (p < s.size() && s[p] >= '0' && s[p] <= '9' && p - start < maxDigits) v = v * 10 + uint64_t(s[p++] - '0');
  if (p == start || p >= s.size() || s[p] != '/') return std::nullopt;
  p++;
  return v;
}

struct Code {
  std::string id;
  uint32_t unit, len, seed, k, b;
  Bytes data;
};

// Everything is bounded here, before anything is kept for it.
std::optional<Code> parse(std::string_view raw) {
  if (raw.size() < STREAM.size() + 18 || raw.substr(0, STREAM.size()) != STREAM || raw[STREAM.size()] != '/') return std::nullopt;
  size_t p = STREAM.size() + 1;
  for (size_t i = 0; i < 16; i++) {
    const char c = raw[p + i];
    if (!((c >= '0' && c <= '9') || (c >= 'A' && c <= 'F'))) return std::nullopt;
  }
  Code f;
  f.id = std::string(raw.substr(p, 16));
  p += 16;
  if (raw[p++] != '/') return std::nullopt;
  const auto unit = number(raw, p, 5), len = number(raw, p, 5), seed = number(raw, p, 10);
  if (!unit || !len || !seed || *unit > MAX_SEGMENTS || *len < 2 || *len > MAX_UNIT || *seed > 0xFFFFFFFFu) return std::nullopt;
  if (raw.size() - p > MAX_B / 2 * 3 + 2) return std::nullopt;
  auto data = b45decode(raw.substr(p));
  if (!data) return std::nullopt;
  f.unit = uint32_t(*unit), f.len = uint32_t(*len), f.seed = uint32_t(*seed);
  f.k = blocks(f.len), f.b = (f.len + f.k - 1) / f.k;
  if (data->empty() || data->size() % f.b) return std::nullopt;
  f.data = std::move(*data);
  return f;
}

TransferId transferOf(const std::string &hex) {
  TransferId id{};
  for (size_t i = 0; i < id.size(); i++) id[i] = uint8_t(std::stoi(hex.substr(2 * i, 2), nullptr, 16));
  return id;
}

}  // namespace

// ---- Sender -----------------------------------------------------------------------------------

Sender::Sender(const TransferId &transfer, Header header, const std::vector<Bytes> &segments, const Key *key, uint32_t repair)
    : id_(hex(transfer.data(), transfer.size())), repair_(repair) {
  // Sound plays as it arrives, so its pieces come in short groups, which already bring each round soon; all else
  // spreads its spare over the whole loop, so that no unit is long without a code.
  if (header.mime.rfind("audio/", 0) == 0) group_ = SOUND_GROUP_CODES;
  else spread_ = true;
  const bool within = segments.size() == 1 && segments[0].size() <= INLINE;
  if (segments.size() > MAX_SEGMENTS) throw std::invalid_argument("too many segments");
  header.segments = within ? 0 : uint32_t(segments.size());
  header.content = within ? segments[0] : Bytes();
  const auto add = [&](const Bytes &plain) {
    Bytes data = sealUnit(key, transfer, uint32_t(units_.size()), plain);
    if (data.size() > MAX_UNIT) throw std::invalid_argument("segment too large");
    const uint32_t len = uint32_t(data.size()), k = blocks(len), b = (len + k - 1) / k;
    data.resize(size_t(k) * b, 0);
    units_.push_back({len, k, b, std::move(data)});
  };
  add(packHeader(header));
  if (!within)
    for (const Bytes &s : segments) add(s);
  first_ = cursor_ = units_.size() > 1 ? 1 : 0;
  done_.assign(units_.size(), 0);
}

bool Sender::still(uint32_t density) const { return units_.size() == 1 && uint64_t(units_[0].k) * units_[0].b <= std::max(density, units_[0].b); }

std::string Sender::code(uint32_t unit, uint32_t seed, uint32_t symbols) const {
  const Unit &u = units_[unit];
  Bytes data(size_t(symbols) * u.b, 0);
  for (uint32_t i = 0; i < symbols; i++) {
    const auto m = systematicMask(seed + i, u.k);
    for (uint32_t j = 0; j < u.k; j++)
      if ((m[j / 64] >> (j % 64)) & 1)
        for (uint32_t x = 0; x < u.b; x++) data[size_t(i) * u.b + x] ^= u.data[size_t(j) * u.b + x];
  }
  return std::string(STREAM) + '/' + id_ + '/' + std::to_string(unit) + '/' + std::to_string(u.len) + '/' + std::to_string(seed) + '/' +
         b45encode(data.data(), data.size());
}

// The spare codes of each unit in a loop: what the spare asks for, and at least enough that the unit comes round
// within about a group however long the loop is. They are interleaved among the ordinary codes at a fixed rate.
void Sender::plan(uint32_t density) {
  planned_ = density;
  const size_t n = units_.size();
  rev_.assign(n, 0);
  credit_.assign(n, 0);
  uint32_t ordinary = 0;
  for (size_t i = 1; i < n; i++) {
    const uint32_t most = std::max(1u, density / units_[i].b);
    ordinary += (units_[i].k + most - 1) / most;
    rev_[i] = (units_[i].k * repair_ + 100 * most - 1) / (100 * most);
  }
  const uint32_t every = std::max(1u, GROUP_CODES * 3 / 4);
  for (int round = 0; round < 3; round++) {
    revTotal_ = 0;
    for (size_t i = 1; i < n; i++) revTotal_ += rev_[i];
    const uint32_t loop = ordinary + revTotal_ + (ordinary + revTotal_) / HEADER_EVERY;
    for (size_t i = 1; i < n; i++) rev_[i] = std::max(rev_[i], (loop + every - 1) / every);
  }
  revTotal_ = 0;
  for (size_t i = 1; i < n; i++) revTotal_ += rev_[i];
  revEvery_ = std::max(1u, ordinary / std::max(1u, revTotal_));
}

// The next spare code: the unit furthest behind its share, so that the codes of each are evenly spaced.
std::string Sender::revisit(uint32_t density) {
  size_t pick = 1;
  for (size_t i = 1; i < units_.size(); i++) {
    credit_[i] += rev_[i];
    if (credit_[i] > credit_[pick]) pick = i;
  }
  credit_[pick] -= revTotal_;
  const uint32_t symbols = std::max(1u, density / units_[pick].b);
  const std::string out = code(uint32_t(pick), fresh_, symbols);
  fresh_ += symbols;
  return out;
}

std::string Sender::next(uint32_t density) {
  density = std::min(density, MAX_B);
  if (still(density)) return code(0, 0, units_[0].k);
  if (units_.size() > 1 && sinceHeader_ >= HEADER_EVERY) {  // the whole header, in one code
    sinceHeader_ = 0;
    // It is short, so the code is filled up with more symbols of the header, which a receiver has no use for:
    // the point is that it is as dense as the codes around it, not a sparse one that stands out.
    const Unit &h = units_[0];
    return code(0, 0, std::max(h.k, std::min(density, MAX_B) / h.b));
  }
  sinceHeader_++;
  const size_t n = units_.size();
  if (spread_ && n > 1) {
    if (planned_ != density) plan(density);
    if (sinceRev_ >= revEvery_) {
      sinceRev_ = 0;
      return revisit(density);
    }
    sinceRev_++;
  }
  // What a unit gets in its group's turn: itself and a quarter of its spare, the rest being owed to it for
  // the turn of the next group. What fits in the header is short and comes round again at once: it needs no spare.
  const uint32_t own = (repair_ + 2) / 4;
  const auto quota = [&](const Unit &u) -> uint32_t { return n == 1 || spread_ ? u.k : u.k + (u.k * own + 99) / 100; };
  // Spare symbols owed to the units of the group before: one code of them every so often, among this group's.
  if (!late_.empty() && sinceLate_ >= lateEvery_) {
    sinceLate_ = 0;
    lateAt_ %= late_.size();
    Late &l = late_[lateAt_];
    const Unit &u = units_[l.unit];
    const uint32_t symbols = std::min(l.left, std::max(1u, density / u.b));
    const std::string out = code(l.unit, fresh_, symbols);
    fresh_ += symbols;
    l.left -= symbols;
    if (l.left == 0) late_.erase(late_.begin() + lateAt_);
    else lateAt_++;
    return out;
  }
  sinceLate_++;
  for (;;) {
    if (end_ <= first_) {  // a new group: units until they come to about GROUP_CODES codes
      uint32_t codes = 0;
      for (end_ = first_; end_ < n && (codes < group_ || end_ == first_); end_++) {
        const Unit &u = units_[end_];
        const uint32_t total = quota(u), most = std::max(1u, density / u.b);
        codes += (total + most - 1) / most;
      }
      // The spare owed is spread over the turn of this group.
      uint32_t owed = 0;
      for (const Late &l : late_) owed += (l.left + std::max(1u, density / units_[l.unit].b) - 1) / std::max(1u, density / units_[l.unit].b);
      lateEvery_ = std::max(1u, codes / std::max(1u, owed));
    }
    const uint32_t size = end_ - first_;
    for (uint32_t i = 0; i < size; i++) {
      const uint32_t unit = first_ + (cursor_ - first_ + i) % size;
      const Unit &u = units_[unit];
      const uint32_t total = quota(u);
      if (done_[unit] >= total) continue;
      cursor_ = first_ + (unit - first_ + 1) % size;
      const uint32_t most = std::max(1u, density / u.b);
      // Spread evenly, so that the codes of a unit are all of one size and none fuller than it needs to be.
      const uint32_t codes = (total + most - 1) / most, symbols = (total + codes - 1) / codes;
      // First the blocks themselves, then, on this pass and all later ones, symbols never sent before.
      const bool plain = pass_ == 0 && done_[unit] < u.k;
      const std::string out = code(unit, plain ? done_[unit] : fresh_, symbols);
      if (!plain) fresh_ += symbols;
      done_[unit] += symbols;
      return out;
    }
    // Every unit of the group has had its turn: the next group. What is still owed to this one comes with it.
    if (n > 1 && repair_ > own && !spread_)
      for (uint32_t unit = first_; unit < end_; unit++) late_.push_back({unit, (units_[unit].k * (repair_ - own) + 99) / 100});
    first_ = end_;
    end_ = 0;
    if (first_ >= n) {
      first_ = n > 1 ? 1 : 0;
      pass_++;
    }
    cursor_ = first_;
    std::fill(done_.begin(), done_.end(), 0);
  }
}

// ---- Receiver ---------------------------------------------------------------------------------

void StreamReceiver::follow(const std::string &id) {
  id_ = id;
  header_.reset();
  done_.clear();
  partial_.clear();
  held_ = 0;
}

bool StreamReceiver::complete() const { return header_ && done_.count(0) && done_.size() == size_t(header_->segments) + 1; }

Arrived StreamReceiver::push(std::string_view raw, double now) {
  Arrived out;
  const auto f = parse(raw);
  if (!f) return out;
  if (f->id != id_) {
    if (!id_.empty() && now - seen_ < SWITCH_AFTER_MS) return out;
    follow(f->id);
  }
  seen_ = now;
  out.status = Arrived::Seen;
  out.id = f->id;
  out.unit = f->unit;
  if (done_.count(f->unit) || (header_ && f->unit > header_->segments)) return out;

  auto it = partial_.find(f->unit);
  if (it == partial_.end()) {
    if (f->unit && held_ + f->len > max_) return out;  // the header is always taken
    it = partial_.emplace(f->unit, Decoder(f->k, f->len)).first;
    held_ += f->len;
  } else if (it->second.len != f->len) {
    return out;
  }
  bool full = false;
  for (size_t i = 0; i * f->b < f->data.size() && !full; i++)
    full = it->second.add(f->seed + uint32_t(i), Bytes(f->data.begin() + long(i * f->b), f->data.begin() + long((i + 1) * f->b)));
  out.status = Arrived::Progress;
  if (!full) return out;

  Decoder d = std::move(it->second);
  partial_.erase(it);
  held_ -= f->len;
  try {
    Bytes plain = openUnit(d.solve(), keys_, transferOf(f->id), f->unit);
    if (f->unit == 0) {
      header_ = openHeader(plain);
      out.header = header_;
      // Segments taken before the header said how many there are.
      const uint32_t n = header_->segments;
      for (auto u = done_.begin(); u != done_.end();) u = *u > n ? done_.erase(u) : std::next(u);
    } else {
      out.data = std::move(plain);
    }
    done_.insert(f->unit);
    out.status = Arrived::Opened;
  } catch (const std::runtime_error &e) {
    out.status = Arrived::Failed;
    out.error = e.what();
  }
  return out;
}

}  // namespace steganoscope
