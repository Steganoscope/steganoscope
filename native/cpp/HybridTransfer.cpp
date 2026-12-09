#include "HybridTransfer.hpp"

#include <cmath>
#include <stdexcept>

#include "AppKeys.hpp"
#include "containers.hpp"
#include "qr.hpp"

namespace margelo::nitro::steganoscopenative {

std::shared_ptr<HybridTransferReceiverSpec> HybridTransfer::createReceiver(double maxStreams) {
  if (!(maxStreams >= 1 && maxStreams <= 64)) throw std::invalid_argument("maxStreams must be between 1 and 64");
  return std::make_shared<HybridTransferReceiver>(size_t(maxStreams));
}

std::shared_ptr<HybridTransferEncoderSpec> HybridTransfer::createEncoder(const std::shared_ptr<ArrayBuffer>& content, const std::string& name,
                                                                         const std::string& mime, double block) {
  if (!(block >= 1 && block <= ::steganoscope::MAX_B)) throw std::invalid_argument("block out of range");
  if (content->size() > ::steganoscope::MAX_LEN) throw std::invalid_argument("too large to send");
  // The buffer belongs to JavaScript: packFile copies it now, on its thread.
  ::steganoscope::Bytes container = ::steganoscope::packFile(name, mime, content->data(), content->size());
  const auto keys = appKeys();
  if (!keys.empty()) container = ::steganoscope::seal(keys.front(), container);
  if (container.size() > ::steganoscope::MAX_LEN) throw std::invalid_argument("too large to send");
  return std::make_shared<HybridTransferEncoder>(container, ::steganoscope::blockFor(container.size(), uint32_t(block)));
}

static PushStatus status(::steganoscope::Pushed::Status s) {
  switch (s) {
    case ::steganoscope::Pushed::Progress: return PushStatus::PROGRESS;
    case ::steganoscope::Pushed::Ready: return PushStatus::READY;
    case ::steganoscope::Pushed::Corrupt: return PushStatus::CORRUPT;
    default: return PushStatus::IGNORED;
  }
}

Pushed HybridTransferReceiver::push(const std::string& frame, double now) {
  std::lock_guard<std::mutex> guard(lock_);
  const ::steganoscope::Pushed r = rx_.push(frame, now);
  return Pushed(status(r.status), r.id, r.n, r.len, r.rank);
}

std::shared_ptr<Promise<Assembled>> HybridTransferReceiver::finish(const std::string& id) {
  std::optional<::steganoscope::Decoder> d;
  {
    std::lock_guard<std::mutex> guard(lock_);
    d = rx_.take(id);
  }
  if (!d) return Promise<Assembled>::resolved(Assembled(id, std::nullopt, std::string("not ready")));
  auto decoder = std::make_shared<::steganoscope::Decoder>(std::move(*d));
  // Keeps this receiver alive until the work is done, even if JavaScript lets go of it.
  auto self = shared_cast<HybridTransferReceiver>();
  return Promise<Assembled>::async([self, id, decoder]() {
    ::steganoscope::Pushed r = ::steganoscope::Receiver::assemble(id, *decoder);
    if (r.status != ::steganoscope::Pushed::Complete) {
      std::lock_guard<std::mutex> guard(self->lock_);
      self->rx_.hold(id, 0);  // a corrupt stream may be received again at once
      return Assembled(id, std::nullopt, std::string("corrupt stream"));
    }
    try {
      const ::steganoscope::FileItem f = ::steganoscope::openContainer(r.container, appKeys());
      return Assembled(id, ReceivedFile(f.name, f.mime, ArrayBuffer::copy(f.bytes)), std::nullopt);
    } catch (const std::exception& e) {
      return Assembled(id, std::nullopt, std::string(e.what()));
    }
  });
}

void HybridTransferReceiver::hold(const std::string& id, double until) {
  std::lock_guard<std::mutex> guard(lock_);
  rx_.hold(id, until);
}

std::shared_ptr<ArrayBuffer> HybridTransferEncoder::code(double seed) {
  if (!(seed >= 0 && seed <= 4294967295.0) || std::floor(seed) != seed) throw std::invalid_argument("seed must be a 32-bit unsigned integer");
  return ArrayBuffer::copy(::steganoscope::qrPixels(enc_.frame(enc_.useful(uint32_t(seed)))));
}

}  // namespace margelo::nitro::steganoscopenative
