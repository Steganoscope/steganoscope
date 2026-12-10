// The Nitro objects of src/specs/Transfer.nitro.ts, over the core in core/. All of them are used from
// the JavaScript thread only.
#pragma once
#include "HybridTransferReceiverSpec.hpp"
#include "HybridTransferSenderSpec.hpp"
#include "HybridTransferSpec.hpp"
#include "stream.hpp"

namespace margelo::nitro::steganoscopenative {

class HybridTransfer : public HybridTransferSpec {
 public:
  HybridTransfer() : HybridObject(TAG) {}
  double getMaxLen() override { return ::steganoscope::MAX_LEN; }
  std::shared_ptr<HybridTransferReceiverSpec> createReceiver() override;
  std::shared_ptr<HybridTransferSenderSpec> createSender(const std::string& name, const std::string& mime, double width, double height,
                                                         const std::string& levels,
                                                         const std::shared_ptr<ArrayBuffer>& wave, const std::shared_ptr<ArrayBuffer>& preview,
                                                         const std::vector<std::shared_ptr<ArrayBuffer>>& segments, const std::vector<double>& order,
                                                         double repair) override;
};

class HybridTransferReceiver : public HybridTransferReceiverSpec {
 public:
  HybridTransferReceiver();
  Arrival push(const std::string& code, double now) override;
  void forget() override { rx_.forget(); }

 private:
  ::steganoscope::StreamReceiver rx_;
};

class HybridTransferSender : public HybridTransferSenderSpec {
 public:
  explicit HybridTransferSender(::steganoscope::Sender tx) : HybridObject(TAG), tx_(std::move(tx)) {}
  bool still(double density) override;
  std::shared_ptr<ArrayBuffer> code(double density) override;
  void setRepair(double repair) override;

 private:
  ::steganoscope::Sender tx_;
};

}  // namespace margelo::nitro::steganoscopenative
