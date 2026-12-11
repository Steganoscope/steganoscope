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
- **Video is parsed with fixed bounds, and decoded by the system.** A second of video is read only if it is exactly
  the layout the protocol gives: the version, the two parameter sets, the number and sizes of the frames and the size of
  the sound must be within their limits and add up to the bytes that came, and a group is at most 60,000 bytes. Every length
  is checked before anything is allocated, and what is not exactly a group is dropped, never half read. The header's list
  of rungs is held to the same kind of limits. Nothing in a clip is run: its frames are only decoded and drawn, and its
  sound only played. Each group is decoded on its own, with a fresh decoder, so one that is damaged or hostile does not
  carry into the next. The decoding itself is done by the phone's own H.264 decoder, which the app relies on and does not
  check: it reads the frames the app hands it, and a flaw in the system decoder is not something the app can prevent. Only
  an iPhone decodes video; Android has no video.
- **A document is saved only whole, and drawn by the system.** A received document is held in memory until all of its file is
  here; it cannot be saved before that, and what is saved is the file as it was sent. To draw the real pages of a received PDF the
  app gives the whole file to the phone's own PDF renderer (iPhone only), which is a parser of the received file that the
  app relies on and does not check. The app gives it a file only if the file is whole, starts as a PDF, ends with the PDF end marker
  and is at most 64 MB, draws only the page being shown and the next, at a fixed size, and does not draw a PDF that needs a
  password. Scripts and forms in a PDF are not run, and links in it are not followed. A flaw in the system renderer is not something
  the app can prevent. The small page pictures that come before the file are read as pictures only, each at most 24 KB, and
  replaced by the real pages once the file is whole. Android draws no pages. A Word file is never opened: it is shown as
  a card and saved as it came.
- **Links are shown, never followed by themselves.** Only `http` and `https` addresses are links, without
  a user name in them and without unusual characters. A tap opens a sheet with the whole address, and a
  host in letters from another alphabet is marked; the phone's browser opens it only when asked.

- **Pieces of a signed broadcast are checked against its key.** The sending phone makes a key for each
  broadcast and signs every piece with it; its own key, kept in the phone's secure hardware and never leaving
  it, vouches for that key once. A piece that was changed, moved to another broadcast or made by someone without
  the key is dropped like a damaged one, and a broadcast that says it is signed is refused if its pieces are not. The
  receiving phone checks that vouching and shows a small shield on the code with three marks: a creature drawn from the sender's
  key (in colour if a phone with that key greeted), a padlock (closed if signed) and a tick (if content from that key was saved
  here before). The only thing kept about a sender is its key, and only after you save content from it: at most 500 keys, in
  the app's own storage.
- **The greeting uses the microphone, and keeps nothing.** While a screen that shows the creatures is open, the phone plays a
  short fingerprint of its public key as sound above the range most people hear, and listens for those of other phones. Some people, most often children
  and young adults, can hear it, and animals such as dogs, cats and small pets hear it clearly; it is repeated every 9 to 18
  seconds while the screen is open. The last sixteen seconds of
  what it hears are held in memory, read for greetings, and dropped; no sound is stored or sent. A greeting that does not check
  is ignored, and the work spent on one recording is bounded. A phone that was heard greeting is only a creature on the
  screen: it opens nothing and is asked for nothing.
- **Feedback uses the microphone and the speaker the same way.** While a broadcast is sent or read, the phones also play and listen for short
  frames above the range most people hear (a bind of about 2 seconds, a word or a missed of about 1), and the broadcasting phone plays back
  each frame it took in, lower, where people can hear it. Nothing is stored or sent; the last 6 seconds of what the broadcasting phone hears are held in memory and
  dropped. What a frame can change is bounded: the order of the pieces and one notch of speed or density, never past what the person set.

## What is not protected

- **A broadcast is not private.** Anyone who can see the screen can record it, and anyone with
  Steganoscope can open it. Sealing with the app key only keeps other QR readers from reading it: the
  key is inside the app and can be extracted from it.
- **The sender is not identified.** A signature shows that the pieces of a broadcast belong together and were
  made with a key that a phone vouches for, not who holds the phone: anyone with the app has a key and a
  creature, and someone can make keys until one looks like another's. A recording of a signed broadcast, shown
  again, is signed as the original was. A broadcast from a phone without secure hardware, or from a build
  that does not sign, has no signature, and is drawn the same way with an open padlock.
- **The greeting is not secret and not proof.** Anyone holding the app key reads every greeting, and anyone with the app can
  greet with a key of their own. That a sender greeted shows that a phone with the app was near, not who holds it. A greeting carries only 64 bits of a hash of the key, so someone can also make keys until one has a fingerprint, or a creature, like another's.
- **Feedback is not secret and not signed.** Anyone who holds the app key reads every frame, and anyone who has read a code of a broadcast can make a bind for
  it. What a frame can do is limited to the order of the pieces and one notch of speed or density at a time; it cannot start, stop or change what is sent.
- **Size and timing** of a broadcast are visible to anyone who sees the screen.

Report vulnerabilities privately, as described in `SECURITY.md`.
