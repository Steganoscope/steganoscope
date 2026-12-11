# Using the app

The app opens on the camera, ready to receive. It makes no network connections.

## Receive

Point the camera at a QR stream. What is being sent appears on the code itself as it arrives: a
picture appears at once as a blurry whole over it and sharpens as pieces arrive, a message types itself within a second of arriving, and sound takes the code over from
left to right as it plays. Missed codes do not matter, and you can start at any point of a broadcast:
a picture joined at any point is blurry at first and sharpens from there, and sound joined halfway is filled in from there and its beginning comes round
afterwards. Sound plays in order: when the next piece has not arrived it waits, leaves out a hole of up to three seconds after
two seconds without it (a second that comes later is heard on the next round), waits for a longer one, and goes on once
enough has built up to keep ahead of the pieces still to come at the rate they have been arriving, so
it does not run dry again at once. Each second is played from the best of its versions that has arrived, so sound starts
plain and gets clearer as better ones come in. It starts where the plainest version is arriving, which goes round
faster than it plays and so stays ahead of what is heard. In the wave, each second's column is faint and thin
where only the plainest version has arrived and full and solid where the best has, so it fills in as it sharpens. A second missing between seconds that have come (up to three in a row) shows as an amber dot in an empty slot of the wave until it arrives. One that joins in the middle plays on to the end, and the beginning
arrives meanwhile. A message of up to four kilobytes arrives whole; a longer one is cut by size into pieces of about a code
each, at the end of a line where it can be. Its first lines come with the header, so wherever you join you see how it
begins; the pieces that are here are typed in where they belong, and quiet bars stand where a piece has not come yet
and give way to the text when it does. A document (PDF, DOC or DOCX) arrives as the file itself. On an iPhone, a PDF shows small, blurry pictures of its first pages over the code
as they arrive (at most ten pages), with a dot for each page and a dashed outline where a page has not come yet; swipe across the code or use
the arrows to turn pages. A small ring in the corner fills as the file arrives. When the whole file is here, the pages are drawn from it, sharp.
**Save** is available only once the whole file has arrived, and saves it unchanged. A Word file, and any document on Android, is shown as a card
with its name and size. A few marks
are drawn as formatting: `#` before a heading, `-` or `*` before a list item, `**bold**` and `*italic*`, text between
backticks (or between lines of three backticks, which may name a language) in a fixed-width type, and a
blank line between paragraphs as a small gap. Anything else is shown as written.

A small shield is drawn on the lower-right corner of the code, in the code's own perspective, as if it were printed there; it is
not part of the code and is drawn on the receiving phone alone. It is covered by what is drawn over the code, so it is seen only
until the content arrives. Its three marks each answer one question about the sender. The creature, a pixel figure drawn from the
sender's key, is in colour if a phone with that key greeted (below) and only an outline if not. The padlock is closed and gold if
the pieces of the broadcast were checked against a key the sender's phone vouches for, and open and grey if the broadcast is not
signed or its proof does not check. The mark is a green tick if you have saved content from a phone with that key before, and a
question mark if not. The edge of the shield is blue when all three are yes. What is drawn is the same in every case. The creature
is a look, not a name: it does not say who holds the phone, and a tick says only that something from that key was saved here
before.

Saving content from a signed broadcast keeps the sender's key, and nothing else about it, in a small file in the app's own
storage: at most 500 keys, the oldest dropped first, gone when the app is removed. Nothing is kept about senders otherwise.

When other phones nearby have the app open, each shows their creatures, small pixel figures, on the main screen, where they walk
about, over everything, and never sit: they keep walking, and sniff for a second each time their phone chirps. They greet by sound, a sound too high for most adults to hear, which the phone plays and
listens for while it is not playing sound itself; the first time, the phone asks to use the microphone for this. On the screen
of a phone that is broadcasting they walk only in the free ground, never over the code, its sliders or the Stop button, so
that they cannot disturb the transfer; where there is none, none are seen. While something is arriving none are shown. With
reduced motion they stand where they are. A phone's own creature is not shown to it. Each time a chirp is heard, the phone plays it back lower, in the range of hearing (the same
chirp, sixteen kilohertz down), as loud as it came in: loud and with strong sniff arcs for a close phone, faint with weak ones for a
far phone. It plays as a system sound, so it follows the silent switch and the ringer's volume. How loudly a greeting came in, set against
the noise of the room, is a rough sign of how near the phone is. A creature whose greeting came in loudly stays on the screen;
one heard faintly comes in from the side now and then, sniffs, and goes out again, and is away for most of the time. A phone that
is not heard again leaves for good: after about 30 seconds if it was heard faintly, up to 75 if it was heard loudly. It is
only a rough sign, because a phone's speaker, its case and the way it lies also change how loud it is heard. Where a phone has no secure hardware, or the microphone is refused, or the build has no sound for it, it
shows no others. The iOS Simulator has no secure hardware and uses a software key, so that it can take part. Nothing about the phones that greeted is kept after the app closes. The greeting sits just above the range of hearing, between 17.6 and 19.1 kHz, so some people, most often children and young
adults, can hear it as a faint whistle or click, and animals such as dogs, cats and small pets hear it clearly. It lasts a few
seconds and is repeated every 9 to 18 seconds, only while a screen that shows the creatures is open.

While a broadcast is read, the phone reading it tells the phone broadcasting how it is going, by the same kind of sound, while neither is playing
sound or video. It says that it misses codes (slower, less dense), which pieces are missing, where it began reading, and when it has everything. On the
broadcasting phone the creature of the reading phone says "!" in a small pixel speech balloon, a picture of what was said fades in above the code and out
again (a speedometer with an arrow down for slower, a grid of many squares turning into fewer for less dense, a row with a hole and arrows for missed
pieces, a bar with a start mark for where it began, a tick in a circle for everything received, and a greyed speedometer with an arrow up for faster or denser), and the speed
and density sliders move by themselves, a step at a time, with a small ghost over the knob. The sliders never go past where the person put them, and a hand on them
wins for the moment. The reading phone shows the same picture over what it reads, on a dark plate; its shield stays where it is.

The sender looks at a text, or a file of text, and says in the header what kind it is, from the file's name and its start:
code is drawn in a fixed-width type with its keywords, text in quotes, comments and numbers in their own colours, as far as it
has arrived. The languages are JavaScript, TypeScript, Python, C, C++, Java, C#, Go, Rust, Swift, Kotlin, PHP, Ruby, Lua, Perl, R,
Dart, SQL, CSS and shell, with YAML, TOML and INI files, XML and JSON; the words are told apart by the highlight.js library, which
only reads the text. A file's name says which language it is, and so does a first line such as `#!/usr/bin/env python3`, a
`<?php` or `<?xml` tag; a text with neither is taken for a language only when several of its lines clearly show one, and
ordinary writing is never coloured as code. Only the start of a long text is coloured, and a line longer than a few hundred
characters, as minified code has, ends the coloured part. JSON is also laid out with its indentation; a table of comma- or tab-separated values is drawn as aligned columns with a bold first row; and a
page of HTML is drawn as text from a short list of what it may hold (headings, paragraphs, bold and italic, lists, simple tables,
preformatted and code text, line breaks), with nothing run, no styles, no pictures and no addresses fetched; every attribute is
dropped, a tag that is not in the list is ignored and its text shown, and a script, style, frame, form, picture or similar
element is left out with what is inside it. A page, a table or JSON is drawn
once all of it is here, and shown as written until then. A kind the app does not know is drawn as plain text. The kind
decides only how the text is drawn.

An address that starts with `http://` or `https://` is drawn as a link, in blue and underlined. Tapping it opens a sheet that
shows the whole address, marks one with letters from another alphabet, and has **Open** and **Cancel**; **Open** hands it to the
phone's browser. Nothing is opened without that tap, no other kind of address is a link, and the app needs no network to
show a text. A message that fits the code's
square is set in the largest type that fits; a longer one is a tall sheet seen through the square: the window
follows the typing, and a finger moving over the code scrolls it, and a flick keeps it gliding. A bar at the right edge shows where the window is: drag it to
go anywhere in the text, or tap the arrow at either end to jump to the head or the foot. Once you scroll, the
window stays where you put it until you double-tap the text, which sets it following the typing again; when
everything is there it rests at the top.
Once all of a text is here, the blocks of JSON, XML, YAML, settings files (INI and TOML) and code in a language written in braces or by its
indents can be folded. A line that opens a block has an arrow in the margin; tapping the arrow, or anywhere on the line, closes the block to
a line that says what is in it ("3 items", "2 keys", "4 children", "12 lines") or opens it again. The text opens with its outermost
blocks open and what is nested in them closed, and a round button under the code folds it back to that or opens everything. A text that is
still arriving, or has a gap, is shown open, as written; one with very many blocks or nested very deeply is shown as written.
A short video (iPhone only, for now) plays over the code as it arrives, a second of picture and its sound at a time, and
starts again at the beginning when it reaches the end. It can be paused and muted. Under it is a strip with one slot for
each second of the clip: slots fill as their seconds arrive, and a second missing between seconds that have come shows as
an amber dot until it arrives. A clip is small and its pictures few (see Broadcast), so it is for a moment, not for a
film. Each second is decoded on its own.
When the code leaves the view, the content goes with it and sound and video pause; point back to carry on.

**Save**, beside Broadcast, is greyed out while the ring around it fills. A picture can be saved as soon as it
shows, as sharp as it is by then, and the ring goes on filling until it is whole; sound, video and text wait until everything is there. A video is saved as an mp4 only when
every second of it has arrived. It
opens your phone's share menu: a picture is handed over as a sticker (small, with rounded corners and
a soft shadow, on a clear background), sound, video and text as they are. Nothing is saved unless you tap it. **✕** throws away what
arrived.

## Broadcast

Tap **Broadcast** and take a picture or record a short video, choose a picture or a short video from your photos, pick a picture,
audio file or video from Files, record sound, or type a message. Or share a picture, audio file, video, document, text or link to
Steganoscope from another app. Only pictures, audio, video, text (including code, YAML and other settings files, XML, JSON, tables and simple pages) and documents (PDF, DOC and DOCX) can be broadcast. A document is sent as the file it is, whole and unchanged, with no choice of quality; on an iPhone a PDF also sends small pictures of its first pages ahead of the file, for the other phone to show while the file arrives. A broadcast that would take over two minutes at the
current sliders is marked with a warning and about how long it takes; nothing stops it, and faster or
denser sliders shorten it. Photos are saved anew,
at most 1600 pixels on the long side, so that they arrive sooner and do not say where they were taken.
Sound is saved anew too, as a single channel small enough to arrive faster than it plays, so music
loses some quality; on iPhone, a clip of more than a few seconds is sent in three qualities, the plainest ahead of the rest. A video can be broadcast from an iPhone only, for now; on Android it is refused with a message. It is made small
again by the phone's own encoder, a second of each at a time so that it plays as it arrives, in the size and sound chosen (see below). A clip can be about a
minute long; a longer one is refused. Your own copies are not changed. Music services such as Apple Music and Spotify do not hand over their
songs, so it has to be a file or recording of your own. A photo, and on iPhone a sound or a video, is first offered in three levels, shown as three
buttons whose icon grows with the level, with how quickly and how sharply it arrives as two rows of dots. The preview follows the button chosen: a
magnifier shows a detail as that level will arrive, and a sound or video can be tried for about three seconds at that level when its play button is
tapped, with a mute button of its own (a video starts muted); nothing plays until asked. For sound the levels are the best version sent, 16, 32 or 64 kbit/s,
alongside plainer ones; for video they are 64, 96 or 160 points on the long side, with sound of 8, 8 or 16 kbit/s. The size shown for a sound or video is
worked out from the sample, so it is about, not exact. The middle level is the one used when there is no choice, and the broadcast starts at once after it. Keep the screen facing the other
camera, 20 to 40 cm away, and tap **Stop** when done. While a code is shown the screen is at full brightness, for the camera that reads it, but
only the code needs that: the rest of the screen is drawn under a dark layer that leaves it looking as dim as the phone's own brightness setting
had it, with a hole where the code is. The layer is never darker than what keeps the controls to be seen, and there is none when the phone is
already at full brightness. This changes how the screen looks, not how much light it gives: an OLED screen gives less light where it is drawn
dark, an LCD keeps its backlight at full whatever is drawn. On a phone with secure hardware, a broadcast is signed with a key with secure hardware, a broadcast is signed with a key
the phone made for it and vouched for by the phone's own key, which never leaves the hardware; a phone without it
broadcasts unsigned.

On Android there is a shorter way for text: select it in any app, and choose **Broadcast** from the
menu over the selection (often behind its **⋮**). Some apps have menus of their own without it.

Under the code are the sliders, both starting in the middle of their notches. If the other phone struggles,
slow the codes down with the speed slider (the upper one), or thin them out with the lower one: each code
then holds less and is easier to read. Either can be changed at any time without losing what the other
phone already has. The lower slider offers only densities that make different codes, so a short message has
fewer notches than a picture, always an odd number so that there is a middle one. What fits in a single
code is shown as one still code, with no sliders at all. A camera takes about 14 KB a second from a screen
whatever is sent, so the notches of each slider that would pass that, given where the other one stands, are
drawn amber on its track, with an amber ring round the knob when it is on one and an amber warning and code mark
beside the size line; nothing stops it, the codes past what is read are only wasted.
