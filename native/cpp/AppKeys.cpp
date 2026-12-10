#include "AppKeys.hpp"

#include "../generated/app-keys.inc"

namespace margelo::nitro::steganoscopenative {

std::vector<::steganoscope::Key> appKeys() {
  std::vector<::steganoscope::Key> keys(KEY_COUNT);
  for (unsigned k = 0; k < KEY_COUNT; k++)
    for (unsigned i = 0; i < keys[k].size(); i++) {
      const unsigned at = k * unsigned(keys[k].size()) + i;
      keys[k][i] = uint8_t(PIECE_A[at] ^ PIECE_B[at] ^ PIECE_C[at]);
    }
  return keys;
}

}  // namespace margelo::nitro::steganoscopenative
