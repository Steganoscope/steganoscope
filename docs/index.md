# Steganoscope

Steganoscope moves pictures, music, recordings and messages from one phone to another as a stream of QR codes:
one screen shows them, the other phone's camera films them. It needs no network, pairing or radio,
and works entirely offline once installed.

- **Usable on arrival.** The content is sent in pieces, each usable as soon as it is complete: a
  picture is drawn and sound played while the rest is still coming.
- **Erasure-tolerant.** Each code carries a random combination of one piece. The receiver needs about
  as many codes as the piece has blocks, in any order, whichever ones it missed, and can join a
  broadcast at any point.
- **Unreadable to other QR readers.** Anyone with Steganoscope can open a broadcast; to other
  readers the codes are noise.

Throughput is the codes shown a second times the bytes each holds. The sender's sliders set both, from
4 to 15 codes a second and from 250 to 2830 bytes a code. What the camera catches depends on the
phones, the light and the distance, so a faster or denser setting is not always the one that arrives sooner.

| Page | Content |
|---|---|
| [Using the app](app.md) | Receiving and sending |
| [Protocol](protocol.md) | Codes, units and the erasure code |
| [Security](security.md) | What is checked, and what is not protected |
| [Development](development.md) | Repository layout, tests, builds |
