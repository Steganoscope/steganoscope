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

std::shared_ptr<HybridTransferReceiverSpec> HybridTransfer::createReceiver() { return std::make_shared<HybridTransferReceiver>(); }

std::shared_ptr<HybridTransferSenderSpec> HybridTransfer::createSender(const std::string& name, const std::string& mime, double width,
                                                                       double height, const std::string& levels,
                                                                       const std::shared_ptr<ArrayBuffer>& wave,
                                                                       const std::shared_ptr<ArrayBuffer>& preview,
                                                                       const std::vector<std::shared_ptr<ArrayBuffer>>& segments,
                                                                       const std::vector<double>& order, double repair) {
  size_t total = 0;
  for (const auto& s : segments) total += s->size();
  if (segments.empty() || total > ::steganoscope::MAX_LEN) throw std::invalid_argument("too large to send");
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
  std::random_device random;
  for (auto& b : id) b = uint8_t(random());
  const auto keys = appKeys();
  return std::make_shared<HybridTransferSender>(
      ::steganoscope::Sender(id, header, parts, keys.empty() ? nullptr : &keys.front(), whole(repair, 0, 200, "repair"), turns));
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
    out.header = ContentHeader(h.name, h.mime, h.segments, h.width, h.height, h.levels, ArrayBuffer::copy(h.wave), ArrayBuffer::copy(h.content));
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
  return ArrayBuffer::copy(::steganoscope::qrPixels(tx_.next(bytes), version));
}

void HybridTransferSender::setRepair(double repair) { tx_.setRepair(whole(repair, 0, 1000, "repair")); }

}  // namespace margelo::nitro::steganoscopenative
