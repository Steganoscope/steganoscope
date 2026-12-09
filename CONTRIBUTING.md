# Contributing

The project is kept small and easy to audit, because it receives data over an unauthenticated
channel.

## Setup

Node 22.18 or newer.

```bash
npm install
npm test
```

## Guidelines

- **Layout.** The protocol is implemented in C++ in `native/core/`, standard C++ with no platform
  APIs. Add no protocol code in JavaScript.
- **Dependencies.** First-party Expo modules are fine. Open a discussion before adding any other.
  The C and C++ libraries in `native/vendor/` are copies, kept unchanged.
- **Protocol changes.** Any change to what is transmitted (frames, containers, the PRNG or the
  masks) is made in `parameters` of `spec/steganoscope.yaml`. This gives a new protocol identifier, which
  must be recorded as `PROTOCOL` in `native/core/steganoscope.hpp`, together with updated test vectors.
- **Security-sensitive code** (`native/core/`, `.github/workflows/`) needs tests that
  show the adverse case being refused, not only the intended case being accepted.
- **Keys.** Never commit or print keys. The app keys come from the `APP_KEYS` variable when the app is
  built, and stay in native code.
- **Style.** Match the surrounding code, keep comments short, and explain why rather than what.

## Pull requests

1. Open an issue first for anything larger than a small fix.
2. Keep the change focused, and include or update tests.
3. Make sure `npm test` passes.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE). Please also follow the [Code of Conduct](CODE_OF_CONDUCT.md). For vulnerabilities, see [SECURITY.md](SECURITY.md) instead of opening an issue.
