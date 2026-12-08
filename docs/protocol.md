# Protocol

The normative parameters are in [`spec/steganoscope.yaml`](https://github.com/Steganoscope/steganoscope/blob/main/spec/steganoscope.yaml).
This page explains them. The key words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.

## Identifier

The protocol identifier is `STG` followed by the first six hexadecimal digits, in upper case, of
SHA-256 over the canonical JSON (RFC 8785) of `parameters`. Any change to the parameters gives a new
identifier, and a receiver ignores frames that carry another one instead of misreading them. The
current identifier is `STG862ED0`.

## Overview

A sender holds a *container*, a byte string of at most 4 MiB. It splits the container into n
blocks of equal length b (the last one zero-padded) and emits an unbounded sequence of *symbols*.
Each symbol is the exclusive-or of a pseudo-random subset of the blocks, chosen by a 32-bit seed.
Each symbol is written as one *frame* in the QR alphanumeric character set and shown as one QR code.
A receiver that collects any n linearly independent symbols, in any order, reconstructs the
container by Gaussian elimination over GF(2). With uniformly drawn subsets this takes n + 2
symbols on average, whichever frames were lost.

```
 container ──► n blocks ──► symbol(seed) = XOR of blocks selected by mask(seed)
                                 │
                                 ▼
 frame = protocol / stream-id / n / len / seed / base45(symbol) ──► QR code ──► display
```

The channel has no return path. Throughput is the product of the bytes per code, the codes per
displayed image and the images per second, less the codes the receiver fails to decode. QR error
correction duplicates the erasure code, so senders SHOULD use level L for data frames.

## Frames

A receiver MUST reject a frame that does not match the grammar, whose protocol field differs from
its own identifier, whose numeric fields break the constraints, or whose symbol does not decode to
exactly b bytes. These checks MUST precede any allocation proportional to n or len.

Frames of one stream are interchangeable. A sender SHOULD begin at a random seed, so that two
senders showing the same container at once contribute distinct symbols. A receiver MUST ignore a
frame whose n or len disagrees with earlier frames of the same stream.

## Decoding

The receiver keeps, per stream, a matrix in row-echelon form in which row j, when present, has its
lowest set coefficient at column j. An arriving symbol is reduced against the existing rows. If a
non-zero coefficient remains at a column without a row, the reduced symbol becomes that row;
otherwise it is linearly dependent and discarded. When all n rows are present, back-substitution
gives the blocks. The receiver MUST then check that the first eight bytes of SHA-256 over the
container equal the stream identifier.

The cost is O(n²·b/32) word operations per stream, spread over the reception.

## Containers

The first byte of a container is its tag.

**File (tag 3).** Data with a media type and a name. It is not compressed: photos, video and audio
already are. A file MUST NOT be run or rendered as active content, whatever its media type.

**Sealed (tag 6).** A file container encrypted with XChaCha20-Poly1305 under a 32-byte key that
sender and receiver hold in advance. The container names the key only by an 8-byte key id, so several
keys can be in use at once. The nonce is derived from the content, so sealing the same file under the
same key always gives the same bytes, and therefore the same stream.

The app seals everything it sends with an *app key* built into it, so that frames mean nothing to
other QR readers. This is not confidentiality: the key can be extracted from the app. Sealing does
not hide the size or the timing of a transfer.
