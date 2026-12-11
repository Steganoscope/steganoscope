#include "HybridTransfer.hpp"

#include <cmath>
#include <random>
#include <stdexcept>

#include "AppKeys.hpp"
#include "qr.hpp"

namespace margelo::nitro::steganoscopenative {

static uint32_t whole(double v, double least, double most, const char* what) {
  if (!(v >= least && v <= most) || std::floor(v) != v) throw std::invalid_argument(std::string(what) + " out of range");
  return uint32_t(v);
}

// The buffer belongs to JavaScript: this copies it now, on its thread.
static ::steganoscope::Bytes copy(const std::shared_ptr<ArrayBuffer>& b) { return {b->data(), b->data() + b->size()}; }

// Overwrites a secret in a way the compiler may not leave out.
static void wipe(void* p, size_t n) {
  volatile uint8_t* v = static_cast<volatile uint8_t*>(p);
  while (n--) *v++ = 0;
}

HybridTransferSigning::HybridTransferSigning() : HybridObject(TAG) {
  std::random_device random;
  for (auto& b : id_) b = uint8_t(random());
  for (auto& b : signing_.seed) b = uint8_t(random());
}

HybridTransferSigning::~HybridTransferSigning() { wipe(signing_.seed.data(), signing_.seed.size()); }

std::shared_ptr<ArrayBuffer> HybridTransferSigning::message() {
  return ArrayBuffer::copy(::steganoscope::certificateMessage(id_, ::steganoscope::transferKeyOf(signing_.seed)));
}

void HybridTransferSigning::vouch(const std::shared_ptr<ArrayBuffer>& sender, const std::shared_ptr<ArrayBuffer>& certificate) {
  if (sender->size() == 0 || sender->size() > ::steganoscope::MAX_SENDER_KEY) throw std::invalid_argument("sender key of a wrong size");
  if (certificate->size() == 0 || certificate->size() > ::steganoscope::MAX_CERTIFICATE) throw std::invalid_argument("certificate of a wrong size");
  signing_.sender = copy(sender);
  signing_.certificate = copy(certificate);
  vouched_ = true;
}

std::shared_ptr<HybridTransferSigningSpec> HybridTransfer::createSigning() { return std::make_shared<HybridTransferSigning>(); }

double HybridTransfer::hushKeys() { return double(appKeys().size()); }

std::shared_ptr<ArrayBuffer> HybridTransfer::hush(double key, double minute, const std::shared_ptr<ArrayBuffer>& nonce, double n) {
  const auto keys = appKeys();
  const uint32_t k = whole(key, 0, double(keys.size()) - 1, "key"), m = whole(minute, 0, 4294967295.0, "minute");
  const uint32_t count = whole(n, 0, double(::steganoscope::MAX_HUSH), "stream");
  return ArrayBuffer::copy(::steganoscope::hush(keys[k], m, copy(nonce), count));
}

std::shared_ptr<HybridTransferReceiverSpec> HybridTransfer::createReceiver() { return std::make_shared<HybridTransferReceiver>(); }

std::shared_ptr<HybridTransferSenderSpec> HybridTransfer::createSender(const std::string& name, const std::string& mime, double width,
                                                                       double height, const std::string& levels,
                                                                       const std::shared_ptr<ArrayBuffer>& wave,
                                                                       const std::shared_ptr<ArrayBuffer>& preview,
                                                                       const std::vector<std::shared_ptr<ArrayBuffer>>& segments,
                                                                       const std::vector<double>& order, double repair,
                                                                       const std::optional<std::shared_ptr<HybridTransferSigningSpec>>& signing) {
  if (segments.empty()) throw std::invalid_argument("nothing to send");
  std::vector<::steganoscope::Bytes> parts;
  for (const auto& s : segments) parts.push_back(copy(s));

  ::steganoscope::Header header;
  header.name = name;
  header.mime = mime;
  header.width = whole(width, 0, 9999999, "width");
  header.height = whole(height, 0, 9999999, "height");
  header.levels = levels;
  header.wave = copy(wave);
  if (!levels.empty()) header.content = copy(preview);
  std::vector<uint32_t> turns;
  for (const double s : order) turns.push_back(whole(s, 0, ::steganoscope::MAX_SEGMENTS, "order"));

  ::steganoscope::TransferId id;
  const ::steganoscope::Signing* signs = nullptr;
  if (signing && *signing) {
    // The transfer has the identity its signing was vouched for.
    const auto mine = std::dynamic_pointer_cast<HybridTransferSigning>(*signing);
    if (!mine) throw std::invalid_argument("signing of another kind");
    signs = mine->signing();
    if (!signs) throw std::invalid_argument("signing not vouched for");
    id = mine->id();
  } else {
    std::random_device random;
    for (auto& b : id) b = uint8_t(random());
  }
  const auto keys = appKeys();
  return std::make_shared<HybridTransferSender>(
      ::steganoscope::Sender(id, header, parts, keys.empty() ? nullptr : &keys.front(), whole(repair, 0, 200, "repair"), turns, signs));
}

HybridTransferReceiver::HybridTransferReceiver() : HybridObject(TAG), rx_(appKeys()) {}

static ArrivalStatus status(::steganoscope::Arrived::Status s) {
  switch (s) {
    case ::steganoscope::Arrived::Seen: return ArrivalStatus::SEEN;
    case ::steganoscope::Arrived::Progress: return ArrivalStatus::PROGRESS;
    case ::steganoscope::Arrived::Opened: return ArrivalStatus::OPENED;
    case ::steganoscope::Arrived::Failed: return ArrivalStatus::FAILED;
    default: return ArrivalStatus::IGNORED;
  }
}

Arrival HybridTransferReceiver::push(const std::string& code, double now) {
  const ::steganoscope::Arrived a = rx_.push(code, now);
  Arrival out(status(a.status), a.id, a.unit, std::nullopt, std::nullopt, std::nullopt);
  if (a.header) {
    const auto& h = *a.header;
    out.header = ContentHeader(h.name, h.mime, h.segments, h.width, h.height, h.levels, ArrayBuffer::copy(h.wave), ArrayBuffer::copy(h.content),
                              ArrayBuffer::copy(h.sender), ArrayBuffer::copy(h.key), ArrayBuffer::copy(h.certificate));
  } else if (a.status == ::steganoscope::Arrived::Opened) {
    out.data = ArrayBuffer::copy(a.data);
  }
  if (!a.error.empty()) out.error = a.error;
  return out;
}

bool HybridTransferSender::still(double density) { return tx_.still(whole(density, 1, ::steganoscope::MAX_B, "density")); }

std::shared_ptr<ArrayBuffer> HybridTransferSender::code(double density) {
  const uint32_t bytes = whole(density, 1, ::steganoscope::MAX_B, "density");
  // Content in one code keeps its own small grid; otherwise every code has the grid the density allows.
  const int version = tx_.still(bytes) ? 1 : ::steganoscope::qrVersionFor(bytes);
  last_ = tx_.next(bytes);
  return ArrayBuffer::copy(::steganoscope::qrPixels(last_, version));
}

std::string HybridTransferSender::lastText() { return last_; }

void HybridTransferSender::setRepair(double repair) { tx_.setRepair(whole(repair, 0, 1000, "repair")); }

// At most this many at a time: a reading phone names a few stretches, and a late joiner's start is one list.
static constexpr size_t MAX_PREFER = 4096;
void HybridTransferSender::prefer(const std::vector<double>& segments) {
  if (segments.size() > MAX_PREFER) throw std::invalid_argument("too many segments named");
  std::vector<uint32_t> list;
  list.reserve(segments.size());
  for (const double v : segments) list.push_back(whole(v, 0, double(::steganoscope::MAX_SEGMENTS), "segment"));
  tx_.prefer(list);
}

}  // namespace margelo::nitro::steganoscopenative
