// The QR code of a frame, as pixels to draw.
#pragma once

#include <string>

#include "steganoscope.hpp"

namespace steganoscope {

// One byte per module, 0 for dark and 255 for light, row by row, including the quiet zone of
// 4 modules the QR standard asks for: the result is a square. Error correction is level L, or
// higher where that fits in the same size. Throws when the text does not fit in a QR code.
Bytes qrPixels(const std::string &text);

}  // namespace steganoscope
