# Development

## Layout

| Path | Content |
|---|---|
| `spec/steganoscope.yaml` | Protocol parameters and test vectors; the protocol identifier is derived from them |
| `native/core/` | The protocol in C++: codes, erasure code, units, sealing, QR drawing |
| `native/vendor/` | Monocypher (encryption) and Project Nayuki's QR code generator, unchanged copies |
| `app/` dependency `highlight.js` | Colours code in the text drawer (BSD-3-Clause; its licence notice, `node_modules/highlight.js/LICENSE`, goes with any build that includes it) |
| `native/` | `@steganoscope/native`: the core bound to the app with Nitro modules |
| `app/` | The Expo app (Android and iOS) |
| `tools/` | Brand asset generator |
| `site/` | The steganoscope.org page and the steganoscope.app link |
| `docs/` | This documentation |
| `test/` | Tests of the protocol and the native core |

## Tests

```
npm install
npm test                      # native core, app logic (needs a C and C++ compiler)
npm run typecheck -w @steganoscope/app
npm run bundle -w @steganoscope/app  # Metro bundles for Android and iOS
```

The native test compiles `native/core` with the system compiler and runs it against the vectors of
the spec and of `test/vectors/`. The latter are fixed answers that do not depend on the core, and
check what the transfer is built from (masks, SHA-256, XChaCha20-Poly1305). The vectors for units,
headers and transfers in the spec keep the format from changing unnoticed; they do not show that the
core agrees with anything else.

`native/core/bench.cpp` measures how long a broadcast takes to arrive when the camera misses codes, for
different settings of the sender: it sends and receives real codes and models only the camera (independent
misses, or outages of some seconds), starting at a random point of the round. It prints CSV with the mean,
median, 90th and 99th percentile of the time, and for sound the time spent waiting for pieces, and the
silence and pieces left out when each late piece is waited for no longer than it lasts. Its `continuity`
mode instead plays sound by a stricter rule than the receiver's (leaving no hole out, waiting for a lead when it runs dry) and
reports when sound starts, how long and how often it waits after that, and when the first round ends.
Build it as
the test is built, with `bench.cpp` in place of `test.cpp` and `-pthread`, and run it with `spare`,
`schedule`, `audio`, `pieces` (piece lengths), `preroll` (pieces in hand before sound starts), `burst`,
`middle` (sound by code size and speed), `continuity` (sound played by the receiver's rule), `tune` (which spare gives sound the least waiting at each speed and size of code) or `speed` and a number of trials (200 by default).

## Keys

Everything sent is sealed with the first key of `APP_KEYS`, and any of them opens what is received.
A key is 32 random bytes in base64url:

```
openssl rand -base64 32 | tr '+/' '-_' | tr -d '='
```

Keep it in `app/.env.local`, which git ignores, as `APP_KEYS=<key>[,<older key>...]`, or set the
variable of the same name. A build without it sends unsealed. If a key leaks, put a new one first in
an update, and drop the old one in a later update.

The iOS and Android builds run `native/scripts/keys.mjs`, which writes the keys, split in pieces, into
an ignored file that is compiled into the app. They never reach JavaScript or the app configuration.
This only raises the effort of copying a key: the app works offline, so it holds what it needs to open
a broadcast.

## Release pipeline

Releases are built by `.github/workflows/release.yml`, in the `signing` environment, which holds the keys and
tokens; the other workflows hold none of them for pull requests. Every action is pinned to a full commit with its
version in a comment, and `test/workflows.test.mjs` fails on one that is not, on a tool fetched at "latest", and on
`pull_request_target`. Dependabot proposes the newer commits.

An Android build is attested: GitHub records which commit and workflow made the APK, and a list of what is in it
(`npm sbom`, CycloneDX) is attested alongside and published with a release. To check a downloaded APK:

```
gh attestation verify Steganoscope-<version>.apk --repo Steganoscope/steganoscope
```

`.github/CODEOWNERS` names the reviewers of the protocol and its core, the specification, the pipeline and the
security notes. What the repository enforces (reviews, required checks, who may use the `signing` environment) is set
in its settings, not in these files.

## Running the app

The app uses native modules, so it runs in a development build, not in Expo Go:

```
cd app
npx expo run:android    # Android SDK and a device or emulator
npx expo run:ios        # macOS with Xcode, simulator
```

For a plugged-in iPhone, with `APP_KEYS` in `app/.env.local`:

```
npm run ios:device -w @steganoscope/app
```

It builds the release configuration, which carries the JavaScript inside the app, so the phone does
not need to reach your computer. It refuses to build without a key, and afterwards checks that the
app has the keys compiled in and not readable as they are. It regenerates `app/ios` each time. It sets
`STEGANOSCOPE_IOS_PERSONAL_TEAM=1`, for a free Apple ID: a personal team cannot sign Associated Domains,
so this leaves out the steganoscope.app link, and the iOS share extension with it unless
`STEGANOSCOPE_IOS_APP_GROUPS=1` is set too, whose App Group a free Apple ID can sign. With a paid
account, set `STEGANOSCOPE_IOS_PERSONAL_TEAM=0`. A free profile expires after 7 days; build again to
renew it.

To measure a transfer, build with `STEGANOSCOPE_STATS=1`. The camera screen then shows codes per second,
duplicates and rank against n while a stream arrives, and a summary line when it completes. Such a
build also keeps two files in the app's Documents folder, `scanlog.csv` (every code the camera
read) and `sendlog.csv` (what a broadcast took to prepare, its size and settings, whether it was signed and if not why, and the codes
shown each second). The column meanings are at the top of `app/src/lib/scanlog.ts` and
`app/src/lib/sendlog.ts`.

## The native module

`native/` is a Nitro module. `src/specs/Transfer.nitro.ts` declares what JavaScript sees, `npm run
codegen -w @steganoscope/native` generates the bindings into `nitrogen/generated/` (committed), and
`cpp/HybridTransfer.cpp` implements them over `core/`. Expo links it into both platforms. The app
runs on it only (`app/src/lib/engine.ts`): a file goes in on one side and comes out on the other. A
build without it shows an error instead of starting.
The sound of the greeting, and of the feedback that rides on its modem, is made and read there too (`core/chirp.cpp`), on a thread of its
own, so that reading a recording never holds up the screen. Its arithmetic is also written out in JavaScript (`app/test/helpers/chirp.ts`),
which the tests keep: `test/chirp-core.test.mjs` checks that each reads what the other made and that both make the same sound.
Expo Go cannot load it, so use a development build. Node cannot load it either, so the app's tests
use a small stand-in.

After changing the Nitro spec, run the code generator; CI fails if the generated files are out of date.

## Video

A short clip is sent as groups of one second, each with its sound (see [Protocol](protocol.md#header)). The
parts that are plain data are in `app/src/lib` and run in Node, so `npm test` covers them:

| Test | What it checks |
|---|---|
| `app/test/videogroup.test.ts` | The layout of a group, packed and read back; sizes that are zero, too many or larger than what is there are refused before anything is made; bytes of any kind never make the reader throw |
| `app/test/videorungs.test.ts` | The rungs in the header (`video:WxHxF,...`) read back and anything else refused; the best rung held for each second; how long a clip plays |
| `app/test/videoparcel.test.ts` | A clip made into one segment for each second with its sound, sound made to fit the picture, what cannot be sent refused, and what the native module hands back checked |
| `app/test/videoplay.test.ts` | The clock of a clip: starting only once enough is in hand, which second and frame show at any moment, waiting for a second that has not arrived, skipping a short hole, standing still while held, jumping to a second, going round to the beginning, and which seconds are to be decoded ahead |
| `app/test/videosave.test.ts` | A clip is kept only when every second has arrived, each is a whole group and they share one set of stream parameters |

`native/core/test.cpp` checks that video is sent like sound: its first second opens within two short groups, and with two
rungs the plainest gets more spare than the other.

The encoding and decoding of H.264 are in a native module of the app, `app/modules/steganoscope-video`, written for iOS
only (`ios/VideoCodec.swift`); on Android the module is absent and the app refuses video. Node cannot load it, so none
of the tests above runs it. It has no dependency on the app and has been exercised on a Mac only, not on a device.

Keeping a clip as a file is `ios/Mux.swift`, which needs only `ios/VideoCodec.swift`. It has its own test, built with plain
`swiftc` from those two files and a small program of its own: the groups of an encoded clip and tones in each sound rate are
written as an `.mp4` and read back, and the readback must hold every frame byte for byte, the right length, one picture and one
sound track, sound in step with the picture and true silence for a second with none. Out-of-bounds and malformed input (sizes,
frame counts, H.264 and ADTS forms, files that cannot be written) must be refused with an error and leave no file behind.

## Documents

A document is sent as its file, with small page pictures ahead of it where there are any (see [Protocol](protocol.md#header)). The
parts that are plain data are in `app/src/lib/documents.ts` and run in Node, so `npm test` covers them:

| Test | What it covers |
|---|---|
| `app/test/documents.test.ts` | Which files are documents, by type or name; the header's `doc:` levels read back and anything else refused; the parcel with the page pictures first and the file whole and unchanged after them; at most ten pictures, each within its size; Save and the file's progress counting only the file, never handing over a file that is not whole; turning pages and the dots; the checks made before a PDF is given to the renderer; the name a document is saved under |
| `app/test/shared.test.ts`, `app/test/detect.test.ts` | A document is accepted for broadcast and sent under its document type |
| `test/pages.test.mjs` | The page renderer on a Mac (needs `swiftc`): pages of a PDF drawn at the size asked for, and a page past the end, a size out of bounds, a file that is not a PDF, a PDF cut short, a PDF that needs a password, a file larger than the renderer is given, and a missing file all refused with no picture left behind |

Drawing pages is a native module of the app, `app/modules/steganoscope-pages`, written for iOS only (`ios/Pages.swift`, which has no dependency
on the app); on Android the module is absent and a document is a card. Node cannot load it, so none of the tests above runs it except
`test/pages.test.mjs`, which builds `Pages.swift` with plain `swiftc` and runs it on a Mac.

## Protocol changes

Change `parameters` in `spec/steganoscope.yaml`, set `STREAM` in `native/core/stream.hpp` to
the identifier the tests print, and update the vectors.
