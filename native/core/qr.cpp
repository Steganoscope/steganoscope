#include "qr.hpp"

#include "qrcodegen.hpp"

namespace steganoscope {

Bytes qrPixels(const std::string &text) {
  constexpr int QUIET = 4;
  const auto q = qrcodegen::QrCode::encodeText(text.c_str(), qrcodegen::QrCode::Ecc::LOW);
  const int n = q.getSize(), side = n + 2 * QUIET;
  Bytes out(size_t(side) * side, 255);
  for (int y = 0; y < n; y++)
    for (int x = 0; x < n; x++)
      if (q.getModule(x, y)) out[size_t(y + QUIET) * side + x + QUIET] = 0;
  return out;
}

}  // namespace steganoscope
