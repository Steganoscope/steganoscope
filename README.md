# Steganoscope

Steganoscope moves pictures, music, recordings and messages from one phone to another as a stream of QR codes:
one screen shows them, the other phone's camera films them. It needs no network, pairing or radio. The
content goes out in pieces that can each be used as soon as they are complete, so a picture is drawn
and a song played while they arrive. A rateless erasure code lets the receiver miss any codes and start
at any point.

- App for Android and iOS (Expo), working offline.
- Protocol specified in `spec/steganoscope.yaml` and implemented in C++.

Documentation: [docs.steganoscope.org](https://docs.steganoscope.org) (sources in [docs/](docs/index.md)).

## Build and test

Node 22.18 or newer.

```
npm install
npm test
npm run typecheck -w @steganoscope/app
cd app && npx expo run:android      # or run:ios, on macOS
```

## Status

The C++ core is tested in CI. The app does one thing: content that plays while you scan it. It has
been run on an iPhone and in the iOS Simulator; the Android build has not been run on a device. How
fast a transfer goes depends on the phones, the light and the distance; the sender has two sliders
for it (see [docs/app.md](docs/app.md)).

## Licence

[MIT](LICENSE). See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
