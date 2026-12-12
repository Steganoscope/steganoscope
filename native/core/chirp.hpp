// The greeting as sound (docs/protocol.md, Greeting): a short frame of near-ultrasound (17.6 to 19.1 kHz) made as samples and read back
// from a recording. A sweep marks the start, then one tone from sixteen for every four bits, 80 ms each, with soft edges. The sweep's
// direction and pitch, the bits and the order of the tones come from a stream keyed with an app key (`hush`), the minute and a two-byte
// nonce sent as it is. It is not secrecy: anything holding the app key reads it.
// The platform only plays and records (modules/steganoscope-audio); making and reading are here, so that reading, which is most of the
// work, runs in native code and off the thread that draws the screen. app/test/helpers/chirp.ts is the reference this is checked against
// (test/chirp-core.test.mjs). Errors are thrown as std::runtime_error.
#pragma once

#include <functional>
#include <vector>

#include "steganoscope.hpp"

namespace steganoscope {

// The bytes keyed by an app key, for a minute and a nonce: the same for the same three, unrelated otherwise (`hush` in containers.hpp).
using Hush = std::function<Bytes(uint32_t minute, const Bytes &nonce, size_t n)>;

inline constexpr double ULTRA_LEVEL = 0.25;  // the peak asked of the speaker in the band: a quarter of the full scale
inline constexpr double REPLAY_SHIFT = 16000;  // Hz: what a heard greeting is lowered by to be played back where it can be heard
inline constexpr double MAX_SECONDS = 40;      // of recording read, counted back from its end
inline constexpr double MIN_RATE = 40000, MAX_RATE = 192000;  // the band reaches 20 kHz
inline constexpr double MAX_DROP = 8000;

// What a frame looks like on the air: the plain nonce, then `data` bytes and a two-byte check. The label is mixed into the keyed stream
// and the sweep, so each kind of frame has a sweep and tones of its own and a reader of one kind does not read another's.
struct Shape {
  Bytes label;
  size_t nonce, data;
};
inline const Shape GREETING{{}, 2, 8};

// A frame can be sent lower than the plain band by `drop` Hz, and at a peak of its own `level` (0 to 1), to find out where phones hear one another.
struct Tune {
  double drop = 0, level = ULTRA_LEVEL;
};

// The sound of a frame: `data` is exactly `shape.data` bytes and `nonce` exactly `shape.nonce`. Throws for a rate that cannot carry the band.
std::vector<float> chirpMake(const Shape &shape, const Bytes &data, uint32_t minute, const Bytes &nonce, const Hush &hush, double rate, Tune tune = {});

// The very same frame lowered by REPLAY_SHIFT, at most `gain` (0 to 1) of the full scale, to be heard as it is replayed.
std::vector<float> chirpReplay(const Shape &shape, const Bytes &data, uint32_t minute, const Bytes &nonce, const Hush &hush, double rate, double gain);

// A frame as it was heard: which of the `shapes` it was (its place in the list), its data, how loud it came in against the room (0 to 60 dB),
// what it was sent with, which of the keyed streams `hushes` read it, and the band it was read in (0 is the plain one).
struct Found {
  size_t shape;
  Bytes data;
  double level;
  uint32_t minute;
  Bytes nonce;
  size_t hush;
  double drop;
};

// The frames in `pcm` (mono, -1 to 1, recorded at `rate`), each once, in the order heard. `minutes` are those a sender's clock may have been
// at. Only the last MAX_SECONDS are read, and a fixed number of tries are made, so noise cannot keep it busy. A rate that cannot carry the
// band reads nothing.
std::vector<Found> chirpRead(const float *pcm, size_t count, double rate, const std::vector<uint32_t> &minutes, const std::vector<Hush> &hushes,
                             const std::vector<Shape> &shapes, const std::vector<double> &drops = {0});

}  // namespace steganoscope
