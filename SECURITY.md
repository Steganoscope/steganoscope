# Security policy

Steganoscope receives data over an optical channel. Its security model is described in
[docs/security.md](docs/security.md). Reports of weaknesses in that model are welcome.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private reporting instead:
**Security tab → Report a vulnerability** on this repository.

This is a personal project without a service-level agreement. Reports are handled on a best-effort basis, and I will try to acknowledge one within about a week.

## Supported versions

Only the latest commit on `main` is supported.

## What is in scope

- Execution or active rendering of received content.
- Frames that cause excessive memory or time consumption before validation.
- Weaknesses in the release tooling (`.github/workflows/`), such as key disclosure.

## What is out of scope (by design)

- Extracting the app key from the app. It only keeps other QR readers from reading a broadcast.
- The absence of authenticity for received content (only integrity is provided).
