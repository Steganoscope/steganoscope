// The transfer: content sent as units that are each usable on arrival (spec/steganoscope.yaml `code`
// and `symbols`; docs/protocol.md).
//
// A code is "<STREAM>/<transfer id>/<unit>/<unit length>/<seed>/<base45 symbols>". Unit 0 is the
// header, the others are segments. A unit of len bytes is cut into k = ceil(len / SYMBOL) blocks of
// ceil(len / k) bytes, and a code carries the symbols seed, seed + 1, ... of one unit: as many as the
// sender's density allows, so the density can change at any time without losing what has arrived.
#pragma once

#include <map>
#include <set>

#include "containers.hpp"
#include "steganoscope.hpp"

namespace steganoscope {

// Derived from `parameters` in the spec: the tests say what to put here when they change.
inline constexpr std::string_view STREAM = "STG7A8B7F";
inline constexpr uint32_t SYMBOL = 100, MAX_UNIT = 1u << 16, MAX_SEGMENTS = 65535;
// The most bytes of symbols in one code: what the largest QR code (version 40, level L: 4296 alphanumeric
// characters) holds after the longest start of a code, 50 characters, in base 45.
inline constexpr uint32_t MAX_B = 2830;
// A single segment up to this size travels inside the header.
inline constexpr uint32_t INLINE = 4096;
// The most a header may hold when it carries a preview with `levels`: it is a single code, so it has to fit one.
inline constexpr uint32_t MAX_PREVIEW_HEADER = 2400;
// How many times a segment may be named in a sender's order, at most, for each segment there is.
inline constexpr uint32_t MAX_REPEATS = 8;
// One code in this many is the header, so that a receiver that joins late soon knows what it is getting.
// A receiver needs it once, so it is kept to a small share of the codes.
inline constexpr uint32_t HEADER_EVERY = 20;
// Symbols sent beyond the k of each unit, in per cent: enough to make up for the codes a camera misses.
// A quarter of it is sent in the unit's own turn; the rest is slipped in among the codes of the group after
// it, so that a unit that came up short is made good within a few seconds, not a whole pass later.
inline constexpr uint32_t REPAIR = 40;
// The most symbols beyond its k that a spare code of a unit carries: with that many a code alone opens its unit in all but
// one case of 256, and a unit shorter than a code does not fill the code with more than it can use.
inline constexpr uint32_t SPARE_EXTRA = 8;
// Units are sent in groups, one code of each in turn. A group is as many units as make up about this many
// codes (at least one).
inline constexpr uint32_t GROUP_CODES = 100;
// Sound is heard in order, so its pieces are sent a few at a time, each finishing before the next: in a
// large group they would all come in together at its end. A group is at least one piece.
inline constexpr uint32_t SOUND_GROUP_CODES = 8;
// Sound of several rungs starts from the plainest and cannot go on past one of its pieces that is missing, so that rung
// is sent this much more spare than the rest, in per cent of the spare.
inline constexpr uint32_t LOW_BOOST = 50;
// A picture with rungs is drawn tile by tile, so its tiles are sent in groups of about this many codes, each tile
// finishing before the next group's: in a large group they would all land together at its end.
inline constexpr uint32_t LADDER_GROUP_CODES = 24;
// Another transfer is followed only once the current one has not been seen for this long.
inline constexpr double SWITCH_AFTER_MS = 1500;
// Unfinished units kept at once, counted by their length. When it is reached, further units wait for a
// later pass: dropping an old one instead would forget each unit just before its turn came again.
inline constexpr size_t PARTIAL_BYTES = 8u << 20;

class Sender {
 public:
  // `header.segments` is filled in from `segments`. So is `header.content`, when everything fits in the header, unless
  // `header.levels` is set: the content is then a preview and is kept, and the header must fit MAX_PREVIEW_HEADER.
  // `order` names the segments (from 0) in the order of a loop: one named more than once is sent that often, and so
  // comes round sooner; every segment is named at least once. Empty: each once, in turn.
  Sender(const TransferId &transfer, Header header, const std::vector<Bytes> &segments, const Key *key, uint32_t repair = REPAIR,
         const std::vector<uint32_t> &order = {}, const Signing *signing = nullptr);
  // Whether everything fits in one code, which is then all there is to show.
  bool still(uint32_t density) const;
  // The next code to show, holding about `density` bytes at most.
  std::string next(uint32_t density);
  // Whether the spare codes are spread evenly over the whole loop, or slipped into the next group (what sound does).
  void spread(bool on) { spread_ = on; planned_ = 0; }
  // Changes the spare, in per cent, from the next code on; it may change while a transfer is being sent.
  void setRepair(uint32_t repair) { repair_ = repair; planned_ = 0; }
  // Sends these segments (from 0) next, in this order, each with enough new symbols to open from nothing, and then goes on where the loop
  // was. A number that is not a segment is left out, and one already waiting is not put in again.
  void prefer(const std::vector<uint32_t> &segments);

 private:
  struct Unit {
    uint32_t len, k, b;
    Bytes data;  // padded to k * b
  };
  std::string code(uint32_t unit, uint32_t seed, uint32_t symbols) const;
  // The spare of a unit, in per cent: the transfer's, and more for the pieces of the plainest rung of sound (units 1 to lowUnits_).
  uint32_t repairOf(uint32_t unit) const { return unit >= 1 && unit <= lowUnits_ ? repair_ * (100 + LOW_BOOST) / 100 : repair_; }
  // The symbols a spare code of `u` carries: as many as the density allows, but no more than opens the unit.
  static uint32_t spare(const Unit &u, uint32_t density) { return std::max(1u, std::min(density / u.b, u.k + SPARE_EXTRA)); }
  // A spare symbol set for a unit of an earlier group, still to be sent among the codes of this one.
  struct Late {
    uint32_t unit, left;
  };
  std::string id_;
  std::vector<Unit> units_;
  std::vector<uint32_t> slots_;  // the unit of each turn in a loop, a unit with more than one turn having more than one slot
  std::vector<bool> first_occ_;  // whether the slot is the first of its unit: the others bring symbols not sent before
  uint32_t repair_, group_ = GROUP_CODES, first_ = 0, end_ = 0, cursor_ = 0, pass_ = 0, sinceHeader_ = HEADER_EVERY, headerLeft_ = 0, headerSeed_ = 0, fresh_ = 1u << 20;
  std::vector<uint32_t> done_;  // symbols of each slot sent in the current group's turn
  std::vector<Late> late_;      // spare symbols owed to units of the groups before, one code at a time
  std::vector<Late> prefer_;    // segments asked for, to be sent first: the unit and the symbols still to send
  uint32_t lateAt_ = 0, lateEvery_ = 1, sinceLate_ = 0, lowUnits_ = 0;
  // The spread schedule: how many spare codes each unit gets in a loop, and when they come.
  void plan(uint32_t density);
  std::string revisit(uint32_t density);
  bool spread_ = false;
  uint32_t planned_ = 0, revEvery_ = 1, sinceRev_ = 0, revTotal_ = 0;
  std::vector<uint32_t> rev_;
  std::vector<int64_t> credit_;
};

struct Arrived {
  enum Status {
    Ignored,   // not a code, or of another transfer
    Seen,      // of the transfer followed, with nothing new in it
    Progress,  // symbols taken
    Opened,    // a unit is complete: the header, or a segment
    Failed     // a complete unit could not be opened
  } status = Ignored;
  std::string id;
  uint32_t unit = 0;
  std::optional<Header> header;  // with unit 0
  Bytes data;                    // with a segment
  std::string error;
};

// Follows one transfer at a time. It keeps no content: each segment is handed over once, as it opens.
class StreamReceiver {
 public:
  explicit StreamReceiver(std::vector<Key> keys, size_t partialBytes = PARTIAL_BYTES) : keys_(std::move(keys)), max_(partialBytes) {}
  Arrived push(std::string_view code, double now);
  // Starts afresh: the transfer followed is received again from nothing.
  void forget() { follow(""); }
  const std::optional<Header> &header() const { return header_; }
  bool complete() const;

 private:
  void follow(const std::string &id);
  std::vector<Key> keys_;
  size_t max_, held_ = 0;
  std::string id_;
  double seen_ = 0;
  std::optional<Header> header_;
  std::set<uint32_t> done_;
  std::map<uint32_t, Decoder> partial_;
};

}  // namespace steganoscope
