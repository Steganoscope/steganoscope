// The QR code of a frame, as pixels to draw.
#pragma once

#include <string>

#include "steganoscope.hpp"

namespace steganoscope {

// One byte per module, 0 for dark and 255 for light, row by row, including the quiet zone of
// 4 modules the QR standard asks for: the result is a square. Error correction is level L, or
// higher where that fits in the same size. Throws when the text does not fit in a QR code.
// `minVersion` makes it no smaller than that QR version (1 to 40), so that the codes of one transfer have
// the grid of the same size; error correction rises to use the room. See qrVersionFor.
Bytes qrPixels(const std::string &text, int minVersion = 1);

// The version in which any code of a transfer holding `density` bytes of symbols fits: the grid they can
// all be drawn in. 40 when even that is not enough.
int qrVersionFor(uint32_t density);

}  // namespace steganoscope
