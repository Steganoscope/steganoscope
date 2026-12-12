// The Nitro objects of src/specs/Transfer.nitro.ts, over the core in core/. All of them are used from
// the JavaScript thread only.
#pragma once
#include "HybridTransferReceiverSpec.hpp"
#include "HybridTransferSenderSpec.hpp"
#include "HybridTransferSigningSpec.hpp"
#include "HybridTransferSpec.hpp"
#include "stream.hpp"

namespace margelo::nitro::steganoscopenative {

class HybridTransfer : public HybridTransferSpec {
 public:
  HybridTransfer() : HybridObject(TAG) {}
  std::shared_ptr<HybridTransferReceiverSpec> createReceiver() override;
  std::shared_ptr<HybridTransferSigningSpec> createSigning() override;
  double hushKeys() override;
  std::shared_ptr<ArrayBuffer> hush(double key, double minute, const std::shared_ptr<ArrayBuffer>& nonce, double n) override;
  std::shared_ptr<Promise<std::shared_ptr<ArrayBuffer>>> chirpMake(const ChirpShape& shape, const std::shared_ptr<ArrayBuffer>& data, double minute,
                                                                   const std::shared_ptr<ArrayBuffer>& nonce, double key, double rate, double drop, double level) override;
  std::shared_ptr<Promise<std::shared_ptr<ArrayBuffer>>> chirpReplay(const ChirpShape& shape, const std::shared_ptr<ArrayBuffer>& data, double minute,
                                                                     const std::shared_ptr<ArrayBuffer>& nonce, double key, double rate, double gain) override;
  std::shared_ptr<Promise<std::vector<ChirpFound>>> chirpRead(const std::shared_ptr<ArrayBuffer>& samples, double rate, const std::vector<double>& minutes,
                                                              const std::vector<ChirpShape>& shapes, const std::vector<double>& drops) override;
  std::shared_ptr<HybridTransferSenderSpec> createSender(const std::string& name, const std::string& mime, double width, double height,
                                                         const std::string& levels,
                                                         const std::shared_ptr<ArrayBuffer>& wave, const std::shared_ptr<ArrayBuffer>& preview,
                                                         const std::vector<std::shared_ptr<ArrayBuffer>>& segments, const std::vector<double>& order,
                                                         double repair,
                                                         const std::optional<std::shared_ptr<HybridTransferSigningSpec>>& signing) override;
};

// The key of one transfer, made afresh with the transfer's identity. Its seed stays here and is wiped when this goes.
class HybridTransferSigning : public HybridTransferSigningSpec {
 public:
  HybridTransferSigning();
  ~HybridTransferSigning() override;
  HybridTransferSigning(const HybridTransferSigning&) = delete;
  HybridTransferSigning& operator=(const HybridTransferSigning&) = delete;
  std::shared_ptr<ArrayBuffer> message() override;
  void vouch(const std::shared_ptr<ArrayBuffer>& sender, const std::shared_ptr<ArrayBuffer>& certificate) override;
  const ::steganoscope::TransferId& id() const { return id_; }
  // What to sign the units with, or null while the phone's key has not vouched.
  const ::steganoscope::Signing* signing() const { return vouched_ ? &signing_ : nullptr; }

 private:
  ::steganoscope::TransferId id_{};
  ::steganoscope::Signing signing_;
  bool vouched_ = false;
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
  std::string lastText() override;
  void setRepair(double repair) override;
  void prefer(const std::vector<double>& segments) override;

 private:
  ::steganoscope::Sender tx_;
  std::string last_;
};

}  // namespace margelo::nitro::steganoscopenative
