# Security

## What is checked

- **Codes are bounded.** Every code is validated against fixed limits before any allocation that
  depends on its content.
- **Transmission errors** are caught: every unit is sealed or carries a checksum, tied to its transfer
  and its place in it, so a damaged or misplaced one is refused.
- **Received content is data.** Nothing received is run or opens by itself. Text is drawn, not
  interpreted: a few marks (headings, list items, bold, italic and code) change the type, and anything
  else is shown as written. Code and data are coloured by a small reader of their own. A page of HTML is
  read against a short list of elements, with every attribute dropped; a tag outside the list is ignored
  and its text shown, and scripts, styles, frames, forms, pictures and similar elements are left out with
  what is inside them. The readers are linear in the size of
  the text and stop at fixed limits on size, depth, rows and parts, so a hostile text is cut short, not
  followed. The kind of text a header names only picks how it is drawn.
- **Links are shown, never followed by themselves.** Only `http` and `https` addresses are links, without
  a user name in them and without unusual characters. A tap opens a sheet with the whole address, and a
  host in letters from another alphabet is marked; the phone's browser opens it only when asked.

## What is not protected

- **A broadcast is not private.** Anyone who can see the screen can record it, and anyone with
  Steganoscope can open it. Sealing with the app key only keeps other QR readers from reading it: the
  key is inside the app and can be extracted from it.
- **Content is not authenticated.** The app cannot tell who made a broadcast.
- **Size and timing** of a broadcast are visible to anyone who sees the screen.

Report vulnerabilities privately, as described in `SECURITY.md`.
