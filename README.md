# Steganoscope

Steganoscope moves pictures, music, recordings and messages from one phone to another as a stream of QR codes:
one screen shows them, the other phone's camera films them. It needs no network, pairing or radio. A
rateless erasure code lets the receiver miss any codes and start at any point; it needs about n + 2
codes for n blocks.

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

The C++ core is tested in CI. The app is being reduced to one feature, content
that plays while you scan it; see the open pull requests for what has been tried on a device. Transfer
speed over the camera has not been measured yet.

## Licence

[MIT](LICENSE). See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
