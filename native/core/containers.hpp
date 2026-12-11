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
  // Who vouches for the transfer (docs/protocol.md, Signing): the key of the sender's phone and its certificate over this
  // transfer's own key, which signs every unit. The core takes the first two as bytes and leaves their checking to the
  // platform; `key` is empty (no signing) or 32 bytes. `sender` and `certificate` are both there or both not.
  Bytes sender{}, key{}, certificate{};
};

inline constexpr size_t MAX_WAVE = 64, MAX_LEVELS = 200;
inline constexpr size_t SIGNATURE = 64, MAX_SENDER_KEY = 65, MAX_CERTIFICATE = 72;

using TransferKey = std::array<uint8_t, 32>;

// What a sender gives to sign a transfer: the seed of the transfer's own key, made afresh for each transfer, and the
// sender's key with its certificate over the transfer's key (certificateMessage), made by the phone's own secure hardware.
struct Signing {
  std::array<uint8_t, 32> seed;
  Bytes sender, certificate;
};

// The public key of the transfer's own key, and its secret half (which signs: to be wiped when the transfer is made).
TransferKey transferKeyOf(const std::array<uint8_t, 32> &seed);
using TransferSecret = std::array<uint8_t, 64>;
TransferSecret transferSecretOf(const std::array<uint8_t, 32> &seed);

// The keyed stream of the ultrasound greeting (docs/protocol.md, Greeting): `n` bytes that are the same for the same app
// key, minute and nonce, and unrelated to those of any other. Throws for more than MAX_HUSH bytes or a longer nonce.
inline constexpr size_t MAX_HUSH = 2048, MAX_HUSH_NONCE = 16;
Bytes hush(const Key &key, uint32_t minute, const Bytes &nonce, size_t n);

// What the sender's key signs: that this key is the one for this transfer.
Bytes certificateMessage(const TransferId &transfer, const TransferKey &key);
// A sealed unit with the transfer's signature on it, which also ties it to its transfer and position.
Bytes signUnit(const TransferSecret &secret, const TransferId &transfer, uint32_t unit, const Bytes &sealed);
bool isSigned(const Bytes &unit);
// A signed unit without its signature, unchecked: for the header, which names the key that checks it.
Bytes withoutSignature(const Bytes &signedUnit);
// The sealed unit inside a signed one. Throws if it was changed or moved, or is not signed with `key`.
Bytes checkUnit(const TransferKey &key, const TransferId &transfer, uint32_t unit, const Bytes &signedUnit);

// The name is shortened to 60 bytes, so that the header stays small enough to repeat often.
Bytes packHeader(const Header &header);
Header openHeader(const Bytes &unit);

// A unit is sealed under `key` or, without one, carries a checksum. Either ties it to its transfer and
// its position, so that it cannot be taken for another.
Bytes sealUnit(const Key *key, const TransferId &transfer, uint32_t unit, const Bytes &plain);
// Throws if the unit was changed or moved, or is sealed with none of `keys`.
Bytes openUnit(const Bytes &sealed, const std::vector<Key> &keys, const TransferId &transfer, uint32_t unit);

}  // namespace steganoscope
