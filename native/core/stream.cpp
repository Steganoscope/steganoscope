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
  unit_ = units_.size() > 1 ? 1 : 0;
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

std::string Sender::next(uint32_t density) {
  density = std::min(density, MAX_B);
  if (still(density)) return code(0, 0, units_[0].k);
  if (units_.size() > 1 && sinceHeader_ >= HEADER_EVERY) {  // the whole header, in one code
    sinceHeader_ = 0;
    return code(0, 0, units_[0].k);
  }
  sinceHeader_++;
  const Unit &u = units_[unit_];
  const uint32_t most = std::max(1u, density / u.b);
  // What fits in the header is short and comes round again at once: it needs no spare symbols.
  const uint32_t total = units_.size() == 1 ? u.k : u.k + (u.k * repair_ + 99) / 100;
  // Spread evenly, so that the codes of a unit are all of one size and none fuller than it needs to be.
  const uint32_t codes = (total + most - 1) / most, symbols = (total + codes - 1) / codes;
  // First the blocks themselves, then, on this pass and all later ones, symbols never sent before.
  const bool plain = pass_ == 0 && sent_ < u.k;
  const std::string out = code(unit_, plain ? sent_ : fresh_, symbols);
  if (!plain) fresh_ += symbols;
  sent_ += symbols;
  if (sent_ >= total) {
    sent_ = 0;
    if (units_.size() == 1 || ++unit_ == units_.size()) {
      unit_ = units_.size() > 1 ? 1 : 0;
      pass_++;
    }
  }
  return out;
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
    it = partial_.emplace(f->unit, Decoder(f->k, f->len, true)).first;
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
