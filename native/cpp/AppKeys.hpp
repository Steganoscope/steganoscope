// The keys built into the app, current first (scripts/keys.mjs). They stay in native code.
#pragma once
#include <vector>
#include "containers.hpp"

namespace margelo::nitro::steganoscopenative {

std::vector<::steganoscope::Key> appKeys();

}  // namespace margelo::nitro::steganoscopenative
