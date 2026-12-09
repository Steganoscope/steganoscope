# Steganoscope

Steganoscope moves pictures, music, recordings and messages from one phone to another as a stream of QR codes:
one screen shows them, the other phone's camera films them. It needs no network, pairing or radio,
and works entirely offline once installed.

- **Erasure-tolerant.** Each code carries a random combination of the data. The receiver needs
  about as many codes as the data has blocks, in any order, whichever ones it missed, and can join a
  broadcast at any point.
- **Unreadable to other QR readers.** Anyone with Steganoscope can open a broadcast; to other
  readers the codes are noise.

Throughput is set by the screen and the camera. It has not been measured yet.

| Page | Content |
|---|---|
| [Using the app](app.md) | Receiving and sending |
| [Protocol](protocol.md) | Frames, erasure code and containers |
| [Security](security.md) | What is checked, and what is not protected |
| [Development](development.md) | Repository layout, tests, builds |
