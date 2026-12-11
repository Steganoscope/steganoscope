# Protocol

The normative parameters are in [`spec/steganoscope.yaml`](https://github.com/Steganoscope/steganoscope/blob/main/spec/steganoscope.yaml).
This page explains them. The key words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.

## Identifier

The protocol identifier is `STG` followed by the first six hexadecimal digits, in upper case, of
SHA-256 over the canonical JSON (RFC 8785) of `parameters`. Any change to the parameters gives a new
identifier, and a receiver ignores codes that carry another one instead of misreading them. The
current identifier is `STG7A8B7F`.

## Overview

A broadcast is a *transfer*: content cut into *units* that are each usable as soon as they are
complete, so that a picture can be drawn and a song played while the rest is still coming. Unit 0 is
the *header*, which says what the content is. Units 1 and up are *segments*: a tile of a picture, a
second of sound or of video, a part of a text of about a code. Content short enough to fit in the header has no
segments.

Every unit is sealed or checksummed (below), cut into blocks, and sent as *symbols*. Each symbol is the
exclusive-or of a subset of the unit's blocks, chosen by a 32-bit seed. A *code* carries the symbols
seed, seed + 1, … of one unit, written in Base45 and shown as one QR code. A receiver that collects
any k linearly independent symbols of a unit, in any order, reconstructs it by Gaussian elimination
over GF(2). With uniformly drawn subsets this takes k + 2 symbols on average, whichever codes were
lost.

```
 content ──► header + segments ──► unit = seal(bytes) ──► k blocks ──► symbols(seed, seed+1, …)
                                                                             │
 code = protocol / transfer / unit / len / seed / base45(symbols) ◄──────────┘ ──► QR code
```

The channel has no return path. Throughput is the product of the bytes per code, the codes per second,
less the codes the receiver fails to decode. QR error correction duplicates the erasure code, so
senders SHOULD use level L.

## Codes

A receiver MUST ignore a code that does not match the grammar, whose protocol field differs from its
own identifier, whose numbers break the limits, or whose symbols do not decode to a whole number of
symbols of b bytes. These checks MUST precede any allocation that depends on the code.

The *transfer* is 8 random bytes the sender chooses for each broadcast. Codes of one transfer are
interchangeable. A receiver MUST ignore a code whose unit length differs from earlier codes of that
unit.

## Symbols

A unit of len bytes is cut into k = ceil(len / 100) blocks of b = ceil(len / k) bytes, the last one
zero-padded. Symbol *s* is the exclusive-or of the blocks its mask selects:

- For s < k, the block s alone. A receiver that sees each of these has the unit without any elimination.
- For s ≥ k, the mask comes from the generator named in the spec, seeded with s. A mask that selects
  nothing selects block s mod k instead.

A sender shows as many symbols in a code as its density allows, up to 2830 bytes of them: what the largest QR code
holds after the start of the code, and the most a receiver accepts. Because
every symbol stands alone, the density can change at any time without losing what has arrived.

The receiver keeps, per unit, a matrix in row-echelon form in which row j, when present, has its lowest
set coefficient at column j. An arriving symbol is reduced against the existing rows. If a non-zero
coefficient remains at a column without a row, the reduced symbol becomes that row; otherwise it is
linearly dependent and discarded. When all k rows are present, back-substitution gives the blocks.

## Units

The first byte of a unit is its tag. Both kinds are tied to their transfer and position by
*tie* = tag, transfer, position (four bytes, big-endian), so a unit cannot be passed off as another, or
moved to another transfer.

**Plain (tag 0).** The bytes, with a checksum: the first 8 bytes of SHA-256 over tie and the bytes. It
catches damage, not forgery.

**Sealed (tag 1).** The bytes encrypted with XChaCha20-Poly1305 under a 32-byte key that sender and
receiver hold in advance, with tie as associated data. Nothing on the wire says which key: a receiver
tries each it has, the current one first, so that a key that leaked can be retired in an update. The
nonce is derived from the bytes and tie, so sealing the same bytes in the same place always gives the
same unit.

The app seals everything it sends with an *app key* built into it, so that the codes mean nothing to
other QR readers. This is not confidentiality: the key can be extracted from the app. The header is
sealed too, so the type and name of the content stay inside the seal. Sealing does not hide the size
or the timing of a transfer.

**Signed.** A unit of a signed transfer has the flag 0x80 set on its tag and 64 bytes at its end, the signature of the
transfer's own key; see Signing under Header. Plain and sealed units are signed alike.

## Header

The header is one line of text and then the content, if it is short, or a preview. It gives the media type, a
name, the number of segments, two sizes, the *levels*, the three fields of the signing (below) and the loudness:

| Content | width | height | levels | wave |
|---|---|---|---|---|
| Picture | its width | its height | the rungs, below | – |
| Sound | length in milliseconds | length of each segment in milliseconds | – or the rungs, below | loudness from start to end |
| Video | width of the picture | height of the picture | the rungs, below | – |

`levels` is `-` for content that has none. Otherwise it is at most 200 characters of letters, digits, colons,
commas and dots, and what is in it depends on the type; the core checks the characters and nothing more. With
levels, the header must stay within 2400 bytes, so that it is a small number of codes, and its content is a
preview, not the content.

**Pictures.** A picture is sent as *rungs*: the same picture at several sizes, each complete and standing alone,
so that a receiver that has any of them can draw the picture, and one that has a larger rung draws that over the
smaller. `levels` lists the rungs from the smallest to the largest, as `WxHxT` separated by commas: the size of the
rung and the side of its tiles, a multiple of 16. A rung is cut into tiles of that side, fewer at the right and
bottom edges, and each tile is an image of its own. The segments are the tiles of the first rung, going along a row
and then down, then those of the next rung and so on, so a rung's first segment is the number of tiles before it; a
receiver MUST refuse levels that do not add up to the number of segments, that do not grow from rung to rung, or that
have more than 8 rungs, 4096 tiles in a rung or a side beyond 16384. The largest rung is `width` by `height`. The
preview in the header is a small picture of the whole, which is all there is to see until tiles arrive.

**Sound in rungs.** A sound of more than a few pieces may be sent as rungs too: the same clip encoded again at lower
rates, each rung whole and standing alone, so that a listener can start at once from the lowest and hear the better
ones as they arrive. `levels` is `kbps:` and the rates in kbit/s, lowest first, separated by commas (for instance
`kbps:8,16,32`). Every rung has the same number of pieces of 1.024 seconds (the last may be a little longer), and the
segments are the pieces of the lowest rung in order, then those of the next and so on, so piece *t* of rung *r* is
segment *r* times the pieces in a rung plus *t*. A receiver plays, for each piece, the best rung that has arrived for it,
and MUST refuse levels that are not in that form, that do not rise from rung to rung, that name more than 4 rungs or a
rate above 320, or whose segments do not divide among the rungs. A sound without levels is one rung.

**Video.** A short clip is sent as groups of one second, each a segment that stands alone: the picture of that second
and the sound that goes with it. A group is 1.024 seconds long, as long as a piece of sound in rungs, so
that picture and sound of one segment cannot drift apart. `levels` is `video:` and one `WxHxF` for each rung, smallest
first, separated by commas (for instance `video:96x72x6`): the width and height of the picture and the number of frames
in each group. *F is frames to a group of 1.024 seconds, not a rate in frames a second.* As with sound, every rung has
the same number of groups, and the segments are the groups of the first rung in time order, then those of the next and
so on, so group *t* of rung *r* is segment *r* times the groups in a rung plus *t*. A receiver shows, for each second,
the best rung that has arrived for it, and MUST refuse levels that are not in that form, whose sides are not from 1 to
640 or whose frames are not from 1 to 30, whose pictures do not grow in area from rung to rung, that name more than 4
rungs, or whose segments do not divide among the rungs. The header's `width` and `height` are those of the largest rung,
its name ends in `.mp4`, its type is `video/mp4`, and its content is a preview: the first picture of the clip as a small
WebP image, as for a picture. The length of a clip is the groups in a rung times 1.024 seconds. The app sends one rung,
96 by 72 with 6 frames to a group, and at most 64 groups, a little over a minute; the format allows up to 4 rungs.

A group is laid out as follows, every length being checked against what is there before anything is made of it:

| Bytes | Content |
|---|---|
| 1 | version, 1 |
| 1, then that many | length of the sequence parameter set (SPS), 1 to 255, and the SPS |
| 1, then that many | length of the picture parameter set (PPS), 1 to 255, and the PPS |
| 1 | number of frames, 1 to 30 |
| 2 for each frame | length of the frame, 1 to 65535, most significant byte first |
| 2 | length of the sound, 0 to 65535 |
| the lengths summed | the frames, in order, then the sound |

A group is at most 60,000 bytes, so that it and its seal fit a unit, and a receiver MUST read nothing that is not exactly
this: the lengths must add up to the bytes there are. The group carries both parameter sets, so a receiver that joins
anywhere starts at the next group and decodes each one on its own. The frames are H.264, baseline profile, with no
reordering: the first is a key frame and the rest follow it in order, each as the encoder wrote it into an mp4, every NAL
unit behind four bytes of its length. The sound is that second of audio in AAC, as a piece of sound is, and may be empty:
a clip with no sound is sent without. The app lets the picture decide how long a clip is, making up the sound with
silence or leaving out what is beyond the picture.

**Text in pieces.** A text too long for the header is cut into pieces of about a code each, at the end of a line where it
can be, and `levels` is `text:` and the number of bytes of the whole. The header's content is its first lines, up to
about 800 bytes, so that a receiver that joins at any point can show how the text begins; a piece that has not
arrived stands as a gap of about the size its share of those bytes would be. The pieces themselves are the segments, in
order, and the whole text is their bytes put together.

**Documents.** A document (PDF, DOC or DOCX, under the types `application/pdf`, `application/msword` and
`application/vnd.openxmlformats-officedocument.wordprocessingml.document`) is sent as the file it is: its bytes, cut in
pieces of at most 8,192 bytes, in order, with nothing added to them or taken from them, and the whole file is their
bytes put together. What is saved from it is that file and nothing else. A PDF cannot be drawn from part of its file, so
it may be sent with small pictures of its first pages ahead of the file: `levels` is then `doc:` the number of
pictures (1 to 10), a colon and the number of pages the document has (the pictures' number up to 99,999), and the first
segments are the pictures, one for each page in page order, each a WebP of at most 24,576 bytes, followed by the pieces
of the file, of which there is at least one. With no `levels` the segments are the pieces of the file. The pictures
are only for showing while the file is on its way; a receiver draws the pages from the file as soon as it is whole, and
saves, and hands on, only the file. A document is whole when all the pieces of the file are here, whether or not all the
pictures are. A receiver MUST NOT save or hand on a document that is not whole.

**Signing.** A transfer may be signed, so that a receiver can tell that its pieces belong together and were made
with a key that a phone vouches for. The sender makes a key for that transfer alone (EdDSA over Edwards25519 with
BLAKE2b, a public key of 32 bytes) and signs every unit with it: the unit's tag gets the flag 0x80, and the unit
ends in 64 bytes that sign the text `steganoscope unit`, the transfer, the position and the unit as it stands, flag
set, without the signature. The header names that key (`key`), the public key of the sender's phone (`sender`, a
P-256 key of 33 bytes compressed or 65 uncompressed) and `certificate`: the phone's signature, 64 bytes as r then s
(at most 72 are allowed), over the text `steganoscope certificate`, the transfer and the transfer's key. The phone's
key is made in secure hardware (the Secure Enclave on iPhone, StrongBox or the trusted environment on Android), is
never exported, and is used once for a transfer; the throwaway key signs the units, so signing costs one use of the
hardware and 64 bytes a unit. A header names all three fields, or none and the transfer is not signed.

The core checks every unit against `key` and takes `sender` and `certificate` as bytes; whether the certificate
checks against `sender` is for the platform, which holds P-256. A receiver MUST open the header first and check it
against the key it names, MUST hold the other units until the header is known, and MUST check a unit's signature
before opening it. A unit whose signature does not check is dropped, as noise is. A unit is signed if and only if its
header names a key: a signed unit under a header with none, or an unsigned unit under a header with one, fails the
transfer. A signature shows that a unit belongs to the transfer and was made with the key the header names; the
certificate shows that the phone behind `sender` vouched for that key. Neither says who holds the phone, and a
recording of a signed transfer shown again is as signed as the original.

A receiver MUST treat a type that is not valid as `application/octet-stream`, and bound every number to
seven digits. Content is data: it MUST NOT be run or rendered as active content, whatever its type. The pages of a whole document may be drawn by the platform's own
renderer, from a file that is whole and within a fixed size, and nothing in a document is run. It
is not compressed, because pictures and sound already are.

## Greeting

Phones nearby that have the app open say hello to each other as sound, so that each can show the others. This is
separate from the codes and is not needed to send or receive. A greeting carries one thing, the fingerprint of the
sender's phone's public key, so that a receiver of a signed broadcast, which carries the whole key (the 33 bytes of `sender` in a
signed header), can work out the fingerprint and tell whether the phone behind it has greeted.

**Fingerprint.** The first 8 bytes of SHA-256 over the text `steganoscope fingerprint`, a zero byte and the 33 bytes of the key.
A fingerprint is a name and not a proof: 64 bits are easier to imitate than a whole key, since someone can make keys until one has
a fingerprint, or a creature, that looks like another.

**On the air.** A greeting is a sweep and then 24 tones, each 80 ms long with soft edges (the tone's amplitude follows
a raised cosine to the power of a quarter, so that no click is heard when the pitch changes), at most 0.8 of the full
scale. The tones are sixteen, 100 Hz apart: tone *v* is 17,600 + 100 *v* Hz, so that a symbol carries four bits and the
band is 17.6 to 19.1 kHz. The sweep is 60 ms long and 2,100 Hz wide, under a raised cosine, from `from` up to `from` +
2,100 or the other way round. A recording rate under 40 kHz or over 192 kHz cannot carry the band and is refused.

**Frame.** The sweep; then two bytes of nonce, sent as they are as four tones (each nibble, high first, on the tone of
that number); then the fingerprint followed by its check, CRC-16 with polynomial 0x1021 and start value 0xFFFF over the 8
bytes of the fingerprint, big-endian: 10 bytes, 20 nibbles, high first. Each of the 10 bytes is first exclusive-ored with the
byte of the keyed stream at its position. The tone of the *k*th of those nibbles, from 0, is not its value but the value's
place in a shuffle of 0 to 15 made for that *k* by the stream. The shuffle is made by starting with 0 to 15 in order and,
for *i* from 15 down to 1, taking one byte *b* of the stream and swapping the entry *i* with the entry *b* mod (*i* + 1);
the bytes are taken from after the first 10, fifteen for each *k*, in order. A greeting is 24 tones and the sweep: about two seconds.

**The keyed stream.** `hush(appKey, minute, nonce, n)`: let *K* be HMAC-SHA-256 under the app key of the text
`steganoscope greeting`. Block *j*, from 0, is HMAC-SHA-256 under *K* of the minute (4 bytes, big-endian), the
length of the nonce (1 byte), the nonce, and *j* (4 bytes, big-endian). The stream is the blocks one after another, cut
to *n* bytes; *n* is at most 2,048 and the nonce at most 64 bytes. The minute is the Unix time in minutes. The stream's
first two bytes, for the empty nonce, also fix the sweep: the lowest bit of the first is set for a sweep going up, and
`from` is 17,500 + 200 times the second byte mod 3. The frame uses 310 bytes of it, for the nonce it carries. Vectors
are in `spec/steganoscope.yaml`.

**Replay.** A phone that has read a greeting can play it back where people can hear it: the same sound made again from the fingerprint,
the minute and the nonce it was read with, with every tone and the sweep lowered by 16,000 Hz, so that the band becomes 1.6 to 3.1 kHz,
and at most a given share of the full scale. A phone's own reader does not take it for a greeting, as it is far below the band.

**Reading.** A receiver looks at no more than the last 40 seconds of a recording. It looks for a sweep where the band is
loud, for each sweep that the minutes before, of and after its own, under each app key it holds, may have made, and
reads the 24 tones at the times that follow. It accepts a greeting only if the check at the end is right, which a wrong
app key or a minute further off leaves at about one in 65,536. It gives up after a fixed number of tries in one
recording, so that a steady noise in the band cannot keep it busy.

**What it is.** The keyed stream makes a greeting look unlike a pattern; it is not secrecy. Anyone who holds the app key
can read every greeting, a greeting is a fingerprint of a public key and says nothing that was not already public, and a recording of one
played again is heard as the original was. A greeting says that a phone with the app open was near, and nothing about who
holds it.

**What the app does.** A phone greets 1.5 to 3 seconds after it begins, then every 9 to 18 seconds, the wait chosen at
random each time, and answers 2 to 6 seconds after hearing a phone it had not heard before. With each greeting the phone
takes how far the tone of each symbol stood above the other tones of the same symbol, in decibels, averaged over the greeting
and kept between 0 and 60; it only sets how long a phone is shown, and is not part of the greeting. A phone it has heard is
shown until 30 seconds (heard faintly, at 25 or less) to 75 seconds (heard loudly, at 45 or more) pass without hearing it
again. It listens while it is not playing sound or video, and keeps only the last
16 seconds of what the microphone hears, in memory. Each greeting it reads counts once, however often the recording is looked through
(a phone and the nonce it sent name it), and is played back as a replay, at a share of the full scale from 0.12, for a phone heard
barely (25 decibels or less), to 0.95, for one heard close (45 or more), in steps between.

## Feedback

A phone that is reading a broadcast can tell the phone that is sending it how it is going, as short sounds on the greeting's modem
(above): it is not needed to send or receive, and a sender that hears nothing sends as it always did. There are three kinds of frame.

**Shapes.** A frame is a shape: a label, the size of its nonce and the size of its data. It is made as a greeting is, with its
sweep first, then its nonce sent as it is, then its data and the check (CRC-16 as for the greeting, over the data, big-endian),
masked and shuffled by the keyed stream, but the nonce given to the keyed stream is the label followed by the frame's nonce. So each kind has a
sweep and tones of its own, a reader of one kind does not read another's or a greeting, and no byte says which kind it is. The
greeting's label is empty. The labels are the text `steganoscope feedback bind`, `steganoscope feedback word` and
`steganoscope feedback missed`. A frame of *d* data bytes and an *m*-byte nonce is the sweep and 2*m* + 2(*d* + 2) tones, each 80 ms.

| Frame | Says | Data | Nonce | Tones | On the air |
|---|---|---|---|---|---|
| bind | "I am reading this broadcast, and began here" | 10 bytes | 2 | 28 | about 2.3 s |
| word | a short command | 2 bytes | 1 | 10 | about 0.9 s |
| missed | "these pieces did not come" | 4 bytes | 1 | 14 | about 1.2 s |

**Bind.** The first 4 bytes of the broadcast's identifier (its sixteen hexadecimal digits, as in every code); a nickname of 2 bytes, the
first two of the reader's fingerprint (the greeting's); a handle of 2 bytes, made up at random by the reader for this broadcast; *fresh*,
1 byte, the low eight bits of the number of the first symbol of a code it has just read; *started*, 1 byte, where in the loop it began
reading, as a share of the loop from 0 to 255 (the number of the first piece it read, times 256, over the number of pieces).

**Word.** A handle of 1 byte (the first byte of the bind's) and a word in the high four bits of the second byte, the low four being
spare and ignored: 0 still here, 1 slower, 2 less dense, 3 faster, 4 more dense, 5 all received. 6 to 15 are reserved, read, and acted on by nobody.

**Missed.** A handle of 1 byte, the start of a range of pieces (2 bytes, the piece's number in the broadcast from 0) and its length (1 byte, 1 to 255).
Several ranges are several frames.

**Reading.** A sender looks at the last 6 seconds of what its microphone hears, every second, with the same reader as for the greeting for each
kind of frame, under each app key it holds. It takes a frame in only if the check is right and:
- a bind names its own broadcast by those 4 bytes, comes from a phone whose nickname starts the fingerprint of exactly one phone that has
  greeted, and has a *fresh* that matches a code it showed in the last 10 seconds (so a phone that is only in the room, and not reading the screen, is left out);
- a word or a missed has a handle that is the first byte of the handle of exactly one reader that has bound itself.
A reader that says nothing for 150 seconds is forgotten, and it binds again about every minute (50 to 70 seconds), the first time as soon as it has read a code.
A frame that was taken in is also played back, where people can hear it, as a greeting is: the same sound lowered by 16,000 Hz, at the share of the full
scale it came in at (see Greeting, Replay).

**What a sender does.** It does nothing beyond this, and never goes past the speed and the size of a code that the person set:
- A step down (slower, less dense) at once, at most one in ten seconds for each of speed and density, never below the lowest notch. A step
  back up (faster, more dense) at most one in a minute, and only back to what a step down took away and never past what the person set.
- A command counts for 30 seconds. With several readers the worst one decides: a step down when any live reader has asked for one, a step up
  only when every live reader has asked for one or has been silent for 30 seconds.
- The pieces a missed names are sent first in the next round, each with symbols not sent before (a list of at most 64 ranges is kept, and at most 4,096 pieces are named to the
  sender at once).
- *started*, from a bind that is new to it: the pieces from the start of the loop up to that share go out next, once for each reader, the latest joiner first. A loop shorter
  than 20 seconds ignores it, since the next round is soon enough.

**What a reader says.** It counts the codes it reads against the codes that were shown, from the gaps in the numbers of a unit's symbols; a gap
of a unit it has not seen for 3 seconds is a code that left the view and not a lost one. When half or more of at least 6 expected codes were lost over
4 seconds it says slower; if the loss goes on after that, less dense, then slower again, one after the other (the camera does not say whether
a code was seen and not decoded, so the two are tried and not told apart). What it reads in the 3 seconds after a command is not counted. After a whole round
of the sender, it names the pieces still missing, the first stretch first, one range at a time. When everything is here it says so once. It says at
most one thing in 10 seconds, and nothing that another phone has just said. It says nothing while it plays sound or video.

**What it is.** Nothing signs a frame and no frame is secret: the identifier is in every code on the screen, and anyone who holds the app key reads every
frame. A bind is made by someone who has read a code of that broadcast, who need not be the phone it names. What bounds a frame is what it can change:
the order of the pieces, and one notch of speed or density at a time, never past what the person set, for 30 seconds. A frame damaged on the air passes
its check about once in 65,536, and then must also match a broadcast, a phone that greeted and a code just shown (a bind), or a reader that is bound (a word or a missed).
Two senders in earshot with the first four bytes of an identifier alike is about one in four billion. Vectors for the data of each kind and their
keyed streams are in `spec/steganoscope.yaml`.

## Sending

These are what the app does; none of it is needed for a receiver to work.

- A single segment of up to 4096 bytes travels inside the header, and when the whole header fits in one
  code, that code is the whole transfer and is held still. A header with levels is never the whole transfer.
- Segments go out in groups of about a hundred codes' worth (about twenty-four for content with levels, whose tiles or
  pieces are drawn as they land and so should land one after another, but about eight for sound and video, in rungs or not), one code of each in turn, group after group,
  and round again. For each unit, the blocks themselves come first, then symbols never sent before on this
  pass and every later one. The spare is 40 in 100 of a unit's size. It is not sent in a lump: a code of
  spare, for the unit furthest behind its share, comes at a fixed rate among the others, so that the codes of
  each unit are evenly spaced over the whole round. Every unit gets enough of them to come round within about
  three quarters of a group however long the round is, which a short unit would not otherwise do. A receiver
  that misses a code of a unit then waits seconds for the next, not a round. A spare code carries no more
  symbols than open its unit with a little to spare (8 beyond k), so that a unit shorter than a code is not
  sent in codes much fuller than it needs.
- Sound is sent in groups of about eight codes, so that its pieces finish one after the other and playing
  can start early, with a larger spare than other content (up to 80 in 100, since a piece that comes late stalls
  playback), but no larger than the channel has room for beyond the sound itself: the spare is changed while sending, as
  the speed and the size of a code are, down to 25 in 100 when the channel barely carries the sound. Its round is
  short, so the spare goes to the group after, a quarter in the unit's own turn.
- Video is sent as sound is: in groups of about eight codes, so that its seconds finish one after the other and can be
  shown early, with the same spare (changed while sending as sound's is, by the bytes a second of the clip takes), and
  with the plainest rung getting half as much spare again as the rest when there are two or more. The app sends the
  groups in time order, and names no order of its own.
- The header is sent again about every twenty codes, so that a receiver that joins late soon knows what
  it is getting. A header too long for one code of the density, which one with a preview is, goes out a few codes in
  a row, each with the symbols the density allows and different from the last, and a few times as seldom, so that
  it takes the same share of the codes and none of them is bigger than the others.
- The sender may name the order of a loop: which segment comes when, a segment named more than once being sent
  that often. For a picture it names the tiles of each rung in a spread order, so that any stretch of the loop
  covers the picture evenly and a receiver that joins at any point sharpens it at once, and it names the tiles of
  the smaller rungs several times, as long as that adds no more than a quarter to the loop. For sound in rungs it
  names each rung in time order, spread evenly over the loop, with the lowest rung going round six times and the others
  once, so that the lowest rung comes ahead of the listener faster than it plays and a loop is about two fifths longer
  than the sound alone would make it. The pieces of the lowest rung also get half as much spare again as the rest, since a
  listener starts from that rung and waits at a piece of it that has not come. Every segment is named at
  least once and at most eight times for each segment there is.
- A signed transfer signs every unit before it is cut into codes, and the signature counts toward the unit's size, so a
  unit of 64 KiB less 64 bytes is the most a signed transfer can carry in one. The key that signs is wiped once the
  transfer is made.
- Segments are at most 64 KiB, and a transfer at most 65,535 of them. Nothing else bounds the whole: how long it takes is up to the sender.

## Receiving

- A receiver follows one transfer at a time, and another only once the current one has not been seen for
  about a second and a half.
- It hands each segment on once, as it opens, and keeps none: what to do with it, whether to draw, play
  or save it, is up to the app. Units still being received are held up to a fixed amount; past it, new
  ones wait for a later pass.
- Joining late, it gets the segment being sent first and the beginning on the next pass.
- Segments that arrive before the header are held, and are opened or refused once the header names the key they are
  checked against.
