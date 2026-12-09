# Security

## What is checked

- **Frames are bounded.** Every frame is validated against fixed limits before any allocation that
  depends on its content.
- **Transmission errors** are caught: what is reassembled must match the stream identifier.
- **Received content is data.** Nothing received is run or opens by itself. Text is shown as plain
  text.

## What is not protected

- **A broadcast is not private.** Anyone who can see the screen can record it, and anyone with
  Steganoscope can open it. Sealing with the app key only keeps other QR readers from reading it: the
  key is inside the app and can be extracted from it.
- **Content is not authenticated.** The app cannot tell who made a broadcast.
- **Size and timing** of a broadcast are visible to anyone who sees the screen.

Report vulnerabilities privately, as described in `SECURITY.md`.
