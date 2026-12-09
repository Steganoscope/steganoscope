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

}  // namespace steganoscope
