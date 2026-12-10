// The units of a transfer (spec/steganoscope.yaml `units`): a header and the segments, each sealed under
// a key or carrying a checksum, and tied to its transfer and position. Content is data and is never
// run, whatever its type. Errors are thrown as std::runtime_error.
#pragma once

#include <array>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "steganoscope.hpp"

namespace steganoscope {

using Key = std::array<uint8_t, 32>;

using TransferId = std::array<uint8_t, 8>;

// What is being sent: unit 0. `segments` units follow it; when there are none, the content is here.
// For a picture, width and height are the size of the largest rung, and `levels` lists the rungs and how each is cut
// (docs/protocol.md); `content` is then a small picture that is all there is to see until segments arrive. For sound,
// width is its length and height the length of each segment, in milliseconds, and wave its loudness from start to
// end, at most MAX_WAVE bars. `levels` is empty for what has no rungs.
struct Header {
  std::string name, mime;
  uint32_t segments = 0, width = 0, height = 0;
  Bytes content{};
  Bytes wave{};
  std::string levels{};
};

inline constexpr size_t MAX_WAVE = 64, MAX_LEVELS = 200;

// The name is shortened to 60 bytes, so that the header stays small enough to repeat often.
Bytes packHeader(const Header &header);
Header openHeader(const Bytes &unit);

// A unit is sealed under `key` or, without one, carries a checksum. Either ties it to its transfer and
// its position, so that it cannot be taken for another.
Bytes sealUnit(const Key *key, const TransferId &transfer, uint32_t unit, const Bytes &plain);
// Throws if the unit was changed or moved, or is sealed with none of `keys`.
Bytes openUnit(const Bytes &sealed, const std::vector<Key> &keys, const TransferId &transfer, uint32_t unit);

}  // namespace steganoscope
