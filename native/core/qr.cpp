#include "qr.hpp"

#include <algorithm>
#include <map>

#include "qrcodegen.hpp"

namespace steganoscope {

Bytes qrPixels(const std::string &text, int minVersion) {
  constexpr int QUIET = 4;
  const auto q = qrcodegen::QrCode::encodeSegments(qrcodegen::QrSegment::makeSegments(text.c_str()), qrcodegen::QrCode::Ecc::LOW,
                                                   std::max(1, std::min(40, minVersion)), 40, -1, true);
  const int n = q.getSize(), side = n + 2 * QUIET;
  Bytes out(size_t(side) * side, 255);
  for (int y = 0; y < n; y++)
    for (int x = 0; x < n; x++)
      if (q.getModule(x, y)) out[size_t(y + QUIET) * side + x + QUIET] = 0;
  return out;
}

int qrVersionFor(uint32_t density) {
  // Base 45 takes 3 characters for 2 bytes; the longest start of a code is "<stream>/<id>/<unit>/<length>/<seed>/".
  static std::map<uint32_t, int> known;
  const auto it = known.find(density);
  if (it != known.end()) return it->second;
  int version = 40;
  try {
    version = qrcodegen::QrCode::encodeText(std::string((density * 3 + 1) / 2 + 50, 'A').c_str(), qrcodegen::QrCode::Ecc::LOW).getVersion();
  } catch (const std::exception &) {
  }
  return known[density] = version;
}

}  // namespace steganoscope
