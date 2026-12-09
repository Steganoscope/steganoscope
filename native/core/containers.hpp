// Containers (spec/steganoscope.yaml `containers`): a file, or a sealed (encrypted) file. Files are
// data and are never run, whatever their type. Errors are thrown as std::runtime_error.
#pragma once

#include <array>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "steganoscope.hpp"

namespace steganoscope {

inline constexpr uint8_t TAG_FILE = 3, TAG_SEALED = 6;

using Key = std::array<uint8_t, 32>;

struct FileItem {
  std::string name, mime;
  Bytes bytes;
};

std::array<uint8_t, 8> keyId(const Key &key);

Bytes packFile(std::string_view name, std::string_view mime, const uint8_t *data, size_t len);
FileItem openFile(const Bytes &container);

// The nonce is derived from the content, so sealing one file under one key always gives the same
// bytes and the same stream: relays of it add up. It reveals only whether two are equal.
Bytes seal(const Key &key, const Bytes &inner);
// The inner container, or nothing when none of `keys` has the container's key id.
std::optional<Bytes> unseal(const Bytes &container, const std::vector<Key> &keys);

// Opens a file container, sealed or not.
FileItem openContainer(const Bytes &container, const std::vector<Key> &keys);

// ---- Units of the streaming transfer (stream.hpp) -----------------------------------------------

using TransferId = std::array<uint8_t, 8>;

// What is being sent: unit 0. `segments` units follow it; when there are none, the content is here.
// For a picture, width and height are its size and strip the height of the strip in each segment. For
// sound, width is its length and height the length of each segment, in milliseconds, and wave its
// loudness from start to end, at most MAX_WAVE bars.
struct Header {
  std::string name, mime;
  uint32_t segments = 0, width = 0, height = 0, strip = 0;
  Bytes content{};
  Bytes wave{};
};

inline constexpr size_t MAX_WAVE = 64;

// The name is shortened to 60 bytes, so that the header stays small enough to repeat often.
Bytes packHeader(const Header &header);
Header openHeader(const Bytes &unit);

// A unit is sealed under `key` or, without one, carries a checksum. Either ties it to its transfer and
// its position, so that it cannot be taken for another.
Bytes sealUnit(const Key *key, const TransferId &transfer, uint32_t unit, const Bytes &plain);
// Throws if the unit was changed or moved, or is sealed with none of `keys`.
Bytes openUnit(const Bytes &sealed, const std::vector<Key> &keys, const TransferId &transfer, uint32_t unit);

}  // namespace steganoscope
