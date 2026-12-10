// The pieces the transfer is built from (spec/steganoscope.yaml): the mask generator, the GF(2) decoder
// that turns symbols back into a unit, Base45, SHA-256 and HMAC-SHA-256. They move bytes and know
// nothing of what the bytes mean: containers.hpp is the units, stream.hpp the transfer.
#pragma once

#include <array>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_set>
#include <vector>

namespace steganoscope {

using Bytes = std::vector<uint8_t>;

uint32_t mulberry32(uint32_t &state);
// The coefficient mask of symbol `seed` over n blocks: bit j of word j / 64 selects block j.
std::vector<uint64_t> mask(uint32_t seed, uint32_t n);
// What the transfer uses: symbols 0 to n - 1 are the blocks themselves, and no later one is empty.
std::vector<uint64_t> systematicMask(uint32_t seed, uint32_t n);

std::string b45encode(const uint8_t *data, size_t len);
std::optional<Bytes> b45decode(std::string_view s);

std::array<uint8_t, 32> sha256(const uint8_t *data, size_t len);
// Keys of at most 64 bytes.
std::array<uint8_t, 32> hmacSha256(const uint8_t *key, size_t keyLen, const uint8_t *data, size_t len);
std::string hex(const uint8_t *data, size_t len);

class Decoder {
 public:
  Decoder(uint32_t n, uint32_t len);
  // Adds symbol `seed` (as systematicMask gives it); returns true once all n blocks are determined.
  bool add(uint32_t seed, const Bytes &data);
  Bytes solve();
  uint32_t n, len, b, rank = 0;

 private:
  size_t cw_, dw_;
  std::vector<uint64_t> coef_, data_;
  std::vector<bool> has_;
  std::unordered_set<uint32_t> seen_;
};

}  // namespace steganoscope
