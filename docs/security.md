# Security

## What is checked

- **Codes are bounded.** Every code is validated against fixed limits before any allocation that
  depends on its content.
- **Transmission errors** are caught: every unit is sealed or carries a checksum, tied to its transfer
  and its place in it, so a damaged or misplaced one is refused.
- **Received content is data.** Nothing received is run or opens by itself. Text is drawn, not
  interpreted: a few marks (headings, list items, bold and italic) change the type, links are not
  followed, and anything else is shown as written.

## What is not protected

- **A broadcast is not private.** Anyone who can see the screen can record it, and anyone with
  Steganoscope can open it. Sealing with the app key only keeps other QR readers from reading it: the
  key is inside the app and can be extracted from it.
- **Content is not authenticated.** The app cannot tell who made a broadcast.
- **Size and timing** of a broadcast are visible to anyone who sees the screen.

Report vulnerabilities privately, as described in `SECURITY.md`.
