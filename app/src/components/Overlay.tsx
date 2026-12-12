// What is arriving, drawn onto the code it comes from, in perspective: the code turns into the content.
// A picture prints over it strip by strip, text takes it over at the cursor (a long text is a tall
// sheet that scrolls under the code's square, filling in as it arrives), sound from left to right as it
// plays. Everything is drawn on a square of SIDE units that is then laid onto the code.
import { Canvas, Circle, DashPathEffect, FontSlant, FontWeight, Group, Image, Paragraph, Path, PlaceholderAlignment, Rect, RoundedRect, Skia, TextAlign, TextBaseline, TextDecoration, type SkImage, type SkParagraph } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, ActivityIndicator, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { decode, picture, type Part } from '../lib/pictures.ts';
import { canSave, docOf, dotsOf, fileProgress, isDocument, pagesOf, previewsOf, swipeStep, turned } from '../lib/documents.ts';
import { usePages } from './usePages.ts';
import { Shield } from './Shield.tsx';
import { FoldButton, MuteButton, PauseButton } from './Controls.tsx';
import { useFolding, type Folding } from './useFolding.ts';
import { icons, kb } from './ui.tsx';
import { SymbolView } from 'expo-symbols';
import { useVouch } from './useVouch.ts';
import { LinkSheet } from './LinkSheet.tsx';
import { glide } from '../lib/glide.ts';
import { between, homography, locate, type Quad } from '../lib/quad.ts';
import { bar, hit, offsetAt, thumb } from '../lib/scrollbar.ts';
import { complete, type Item } from '../lib/receive.ts';
import { nearestReady } from '../lib/playorder.ts';
import { soundClarity, soundHoles, soundView } from '../lib/soundrungs.ts';
import { videoMs } from '../lib/videorungs.ts';
import { GROUP_MS } from '../lib/videoplay.ts';
import { waveShape } from '../lib/wavecolumns.ts';
import { shown, type Span } from '../lib/markup.ts';
import { linkAt } from '../lib/links.ts';
import { sheetSpans, spoken } from '../lib/sheet.ts';
import { LAG, TICK, typedStep } from '../lib/typing.ts';
import { join } from '../lib/segments.ts';

const SIDE = 1000, EDGE = 50; // the code, and the white margin around it that the content covers too
const FULL = SIDE + 2 * EDGE;
const BAR = bar(SIDE, EDGE); // the bar of a long text, at its right edge
const BACK = '#12293A', INK = '#EEF3F6', MARK = '#7FC0E8', AMBER_DOT = '#F5A524';

type Sound = { at: number; waiting: boolean; seek: (piece: number) => void; image?: SkImage | null };
type Props = { item: Item; target: RefObject<Quad | null>; visible: boolean; sound: Sound; muted: boolean; paused: boolean; onMute: () => void; onPause: () => void; greeted: (key: Uint8Array) => boolean; known: (key: Uint8Array) => boolean };

export function Overlay({ item, target, visible, sound, muted, paused, onMute, onPause, greeted, known }: Props) {
  const [quad, setQuad] = useState<Quad | null>(null);
  const shown = useRef<Quad | null>(null);

  // The camera reports where the code is some times a second; the content glides between.
  useEffect(() => {
    if (!visible) { shown.current = null; return; }
    let frame = requestAnimationFrame(function step() {
      const to = target.current, from = shown.current;
      if (to && (!from || from.some((p, i) => Math.abs(p.x - to[i].x) + Math.abs(p.y - to[i].y) > 0.5))) {
        shown.current = from ? between(from, to, 0.35) : to;
        setQuad(shown.current);
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, target]);

  const fade = useAnimatedStyle(() => ({ opacity: withTiming(visible ? 1 : 0, { duration: 250 }) }), [visible]);
  const { mime, width } = item.header;
  const vouch = useVouch(item);
  const scroller = useRef<Scroll | null>(null); // set by a text that scrolls
  const taps = useRef<Tap | null>(null);         // set by a text, to find a link under a tap
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => setOpened(null), [item.id]);
  const scrolls = mime.startsWith('text/');
  const spans = useMemo(() => (scrolls ? sheetSpans(item) : null), [item, scrolls]);
  const folding = useFolding(item, spans);
  const document = isDocument(mime);
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [item.id]);
  const real = usePages(document ? item : null, page);
  const pageCount = document ? pagesOf(item, real.count) : 0;
  const here = useRef<Quad | null>(null);
  here.current = quad;
  // A finger on a long text: moving up or down scrolls it, and it glides on when the finger lifts; on the bar at the
  // right edge it drags the bar, and at the bar's ends it jumps to the head or the foot of the text; a double tap
  // sets the text following the typing again.
  const pan = useMemo(() => {
    let from = { x: 0, y: 0 }, last = 0, began = 0, tapped = 0, on: 'text' | 'bar' = 'text', start: ReturnType<typeof hit> = null;
    const side = () => { const q = here.current; return q ? Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y) : 0; };
    const onCode = (x: number, y: number) => { const q = here.current; return q ? locate(q, { x, y }, SIDE) : null; };
    const drag = (x: number, y: number) => {
      const p = onCode(x, y), s = scroller.current;
      if (p && s) s.to(offsetAt(p.y, s.max(), FULL, BAR));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: e => {
        const { locationX: x, locationY: y } = e.nativeEvent, p = onCode(x, y);
        from = { x, y }; last = 0; began = Date.now();
        scroller.current?.stop();
        start = p && hit(p, BAR);
        on = start?.kind === 'bar' ? 'bar' : 'text';
        if (on === 'bar') { scroller.current?.grab(true); drag(x, y); }
      },
      onPanResponderMove: (_, g) => {
        if (on === 'bar') { drag(from.x + g.dx, from.y + g.dy); return; }
        const s = side();
        if (s > 20) scroller.current?.by(-(g.dy - last) * (SIDE / s));
        last = g.dy;
      },
      onPanResponderRelease: (_, g) => {
        const scroll = scroller.current, s = side();
        scroll?.grab(false);
        if (on === 'text' && Math.hypot(g.dx, g.dy) < 8 && Date.now() - began < 300) { // a tap: on a link it asks to open it
          const p = onCode(from.x, from.y), href = p && taps.current?.(p.x, p.y);
          if (href === true) return;
          if (href) { setOpened(href); return; }
        }
        if (on === 'bar' || !scroll) return;
        if (Math.hypot(g.dx, g.dy) < 8 && Date.now() - began < 300) { // a tap
          if (start?.kind === 'up') scroll.to(0);
          else if (start?.kind === 'down') scroll.to(scroll.max());
          else if (Date.now() - tapped < 350) { scroll.follow(); tapped = 0; }
          else tapped = Date.now();
        } else if (s > 20) scroll.fling(-g.vy * (SIDE / s));
      },
      onPanResponderTerminate: () => scroller.current?.grab(false),
    });
  }, []);
  // A finger moving left or right over the code moves the sound; it lands on the start of a piece that has
  // arrived (nearest to where the finger stops).
  const [dragAt, setDragAt] = useState<number | null>(null);
  const clip = mime.startsWith('video/');
  // How long the whole is in milliseconds and how long a piece: for sound its header says; a clip is groups of 1.024 seconds.
  const span = (it: Item) => clip ? { ms: videoMs(it.header.levels, it.header.segments), piece: GROUP_MS } : { ms: it.header.width, piece: it.header.height };
  const live = useRef({ item, sound, at: 0 });
  live.current = { item, sound, at: live.current.at };
  const seekPan = useMemo(() => {
    let base = 0;
    const where = (dx: number) => {
      const q = here.current, side = q ? Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) : 0, { item: it, sound: sd } = live.current;
      const { ms } = span(it);
      return side > 20 ? Math.max(0, Math.min(ms, base + dx * (SIDE / side) / FULL * ms)) : sd.at;
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { base = live.current.sound.at; live.current.at = base; },
      onPanResponderMove: (_, g) => { live.current.at = where(g.dx); setDragAt(live.current.at); },
      onPanResponderRelease: (_, g) => {
        const { item: raw, sound: sd } = live.current, it = soundView(raw), ms = where(g.dx);
        const to = nearestReady(it.parts, Math.min(it.parts.length - 1, Math.floor(ms / span(it).piece)));
        if (to !== null) sd.seek(to);
        setDragAt(null);
      },
      onPanResponderTerminate: () => setDragAt(null),
    });
  }, []);
  // A finger moving left or right over a document turns its pages.
  const turning = useRef({ count: 0, page: 0 });
  turning.current = { count: pageCount, page };
  const turnPan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      const q = here.current, side = q ? Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) : 0, { count, page: now } = turning.current;
      setPage(turned(now, swipeStep(g.dx, side), count));
    },
  }), []);
  const drags = mime.startsWith('audio/') || clip;
  const middle = quad && { x: (quad[0].x + quad[2].x) / 2, y: (quad[0].y + quad[2].y) / 2 };
  // Pause and mute for sound: upright, just under the waveform, following the code.
  const under = quad && (() => {
    const top = { x: (quad[0].x + quad[1].x) / 2, y: (quad[0].y + quad[1].y) / 2 }, bottom = { x: (quad[3].x + quad[2].x) / 2, y: (quad[3].y + quad[2].y) / 2 };
    return { x: top.x + 0.97 * (bottom.x - top.x), y: top.y + 0.97 * (bottom.y - top.y) };
  })();
  return (
    <Animated.View style={[StyleSheet.absoluteFill, fade]} pointerEvents="box-none">
      <Canvas style={StyleSheet.absoluteFill}>
        {quad && (
          <Group matrix={homography(SIDE, quad)}>
            {/* On the code's corner, under the content: the content covers it as soon as it is drawn. */}
            {vouch && <Shield vouch={vouch} greeted={greeted} known={known} side={SIDE} />}
            <Group clip={Skia.XYWHRect(-EDGE, -EDGE, FULL, FULL)}>
              {mime.startsWith('image/') ? <Pictured key={item.id} item={item} />
                : mime.startsWith('audio/') ? <Heard key={item.id} item={item} at={dragAt ?? sound.at} />
                : document ? <Leaf key={item.id} item={item} page={page} real={real.image(page)} />
                : clip ? <Clip key={item.id} item={item} at={dragAt ?? sound.at} image={sound.image ?? null} />
                : <Words key={item.id} item={item} spans={spans ?? []} folding={folding} scroller={scroller} taps={taps} />}
            </Group>
          </Group>
        )}
      </Canvas>
      {/* What a screen reader says of it. */}
      <View accessible accessibilityLabel={mime.startsWith('image/') ? (complete(item) ? 'The received picture' : 'A picture is arriving')
        : document ? (pageCount ? `Document, ${pageCount} pages, page ${page + 1}` : 'A document') : mime.startsWith('audio/') ? `Sound, ${clock(width)} long` : clip ? `Video, ${clock(videoMs(item.header.levels, item.header.segments))} long` : `Message: ${spoken(item)}`} style={{ width: 1, height: 1 }} />
      {vouch && <View accessible accessibilityLabel={vouch.signed ? (greeted(vouch.sender) ? "The sender's phone vouches for these pieces, and it greeted" : "The sender's phone vouches for these pieces") : 'The sender has not vouched for these pieces'} style={{ width: 1, height: 1 }} />}
      {scrolls && <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'} {...pan.panHandlers} />}
      {document && pageCount > 1 && <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'} {...turnPan.panHandlers} />}
      {drags && <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'} {...seekPan.panHandlers} />}
      {(mime.startsWith('audio/') || clip) && under && (
        <View pointerEvents={visible ? 'box-none' : 'none'} style={[styles.controls, { left: under.x - 49, top: under.y - 22 }]}>
          <PauseButton paused={paused} onPress={onPause} />
          <MuteButton muted={muted} onPress={onMute} />
        </View>
      )}
      {folding && under && (
        <View pointerEvents={visible ? 'box-none' : 'none'} style={[styles.controls, { left: under.x - 22, top: under.y - 22 }]}>
          <FoldButton folded={folding.folded} onPress={folding.all} />
        </View>
      )}
      {document && quad && visible && (
        <Pager quad={quad} item={item} page={page} count={pageCount} dots={dotsOf(item, real.count)} onTurn={step => setPage(turned(page, step, pageCount))} />
      )}
      {/* Over the code the spinner needs something dark behind it to be seen. */}
      {opened && visible && <LinkSheet href={opened} onClose={() => setOpened(null)} />}
      {sound.waiting && middle && (
        <View pointerEvents="none" style={[styles.spinner, { left: middle.x - 28, top: middle.y - 28 }]}>
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  controls: { position: 'absolute', flexDirection: 'row', gap: 6 },
  arrow: { position: 'absolute', width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0, 0, 0, 0.45)', alignItems: 'center', justifyContent: 'center' },
  dots: { position: 'absolute', width: 200, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  count: { color: '#fff', fontSize: 15, fontWeight: '600', textShadowColor: 'rgba(0, 0, 0, 0.8)', textShadowRadius: 4 },
  ring: { position: 'absolute', width: 36, height: 36 },
  spinner: { position: 'absolute', width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(0, 0, 0, 0.6)', alignItems: 'center', justifyContent: 'center' },
});

// ---- Pictures ---------------------------------------------------------------------------------

const FADE = 330; // a tile that lands fades in over this many milliseconds

// Redraws, a few dozen times a second, while the newest piece of a picture is still fading in.
function useFading(parts: Part[]) {
  const [, tick] = useState(0);
  const last = parts.reduce((m, p) => Math.max(m, p.born ?? 0), 0);
  useEffect(() => {
    const left = last + FADE - Date.now();
    if (left <= 0) return;
    const timer = setInterval(() => tick(x => x + 1), 33), stop = setTimeout(() => clearInterval(timer), left + 40);
    return () => { clearInterval(timer); clearTimeout(stop); };
  }, [last]);
}

function Pictured({ item }: { item: Item }) {
  const { width, height, parts } = picture(item), moving = useMoving(item);
  useFading(parts);
  if (!parts.length) return null;
  const scale = Math.min(SIDE / width, SIDE / height), w = width * scale;
  const left = (SIDE - w) / 2, top = (SIDE - height * scale) / 2, now = Date.now();
  if (!item.header.levels)
    return (
      <>
        <Rect x={-EDGE} y={-EDGE} width={FULL} height={FULL} color={BACK} />
        <Image image={moving ?? parts[0].image} x={left} y={top} width={w} height={height * scale} fit="fill" />
      </>
    );
  // The preview first, which covers the picture from the start, then the tiles of each rung over it, each fading in
  // as it lands. A tile reaches half a pixel past its own so that no seam shows between two.
  return (
    <>
      <Rect x={-EDGE} y={-EDGE} width={FULL} height={FULL} color={BACK} />
      {parts.map((p, i) => (
        <Image key={`${p.layer}-${i}`} image={p.image} x={left + p.x * scale} y={top + p.y * scale} width={p.width * scale + 0.5} height={p.height * scale + 0.5} fit="fill"
          opacity={p.layer === 'preview' || p.born === undefined ? 1 : Math.min(1, (now - p.born) / FADE)} />
      ))}
    </>
  );
}

// The current frame of a picture that moves (a GIF or a WebP), once it is all here; otherwise null.
function useMoving(item: Item): SkImage | null {
  const done = complete(item) && !item.header.levels;
  const animation = useMemo(() => {
    if (!done) return null;
    const bytes = item.parts.length === 1 ? item.parts[0]! : join(item.parts as Uint8Array[]);
    const a = Skia.AnimatedImage.MakeAnimatedImageFromEncoded(Skia.Data.fromBytes(bytes));
    return a && a.getFrameCount() > 1 ? a : null;
  }, [done, item.id]);
  const [frame, setFrame] = useState<SkImage | null>(null);
  useEffect(() => {
    if (!animation) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      animation.decodeNextFrame();
      setFrame(animation.getCurrentFrame());
      timer = setTimeout(next, Math.max(20, animation.currentFrameDuration()));
    };
    next();
    return () => clearTimeout(timer);
  }, [animation]);
  return animation ? frame : null;
}

// ---- Text -------------------------------------------------------------------------------------

const FONT = Platform.select({ ios: ['Helvetica Neue'], default: ['sans-serif'] });
const MONO = Platform.select({ ios: ['Menlo'], default: ['monospace'] });
// The colours of code: a keyword, text in quotes, a comment, a number.
const TONES = { keyword: '#E58FB8', string: '#9BD38A', comment: '#7C93A3', number: '#E8B77A' };
const SIZES = [150, 128, 110, 96, 84, 74, 66, 60]; // the largest that fits the code's square
const SCROLL_SIZE = 66, MARGIN = 40;               // a longer text is set in this and scrolls
const WIDTH = SIDE - 2 * MARGIN, SCROLL_WIDTH = BAR.strip - MARGIN - 20; // a scrolling text leaves the bar free
const BODY = '#DCE6EC';

const LINE = 1.35; // the height of a line, against the type
// The height of the gap that stands for `bytes` of text, in `size` and `width`: as tall as the text would be, near enough.
const gapHeight = (bytes: number, size: number, width: number) => Math.min(60, Math.max(1, Math.ceil(bytes / Math.max(8, width / (size * 0.5))))) * size * LINE;
// The bars drawn in a gap, a quiet one for each line, of a few widths.
const BAR_WIDTHS = [0.86, 0.7, 0.78, 0.6, 0.82];

// The text laid out in `size`: bold, italic, headings and the small gap between paragraphs as the spans say.
function lay(spans: Span[], size: number, width: number) {
  const builder = Skia.ParagraphBuilder.Make({ textAlign: TextAlign.Left });
  for (const s of spans) {
    if (s.gap !== undefined) { // a piece that has not come: room for the bars that stand in its place
      builder.addPlaceholder(width, gapHeight(s.gap, size, width), PlaceholderAlignment.Baseline, TextBaseline.Alphabetic, 0);
      continue;
    }
    builder
      .pushStyle({
        color: Skia.Color(s.link ? MARK : s.tone ? TONES[s.tone] : s.accent ? MARK : s.bold ? INK : BODY), fontSize: size * s.scale, fontFamilies: s.mono ? MONO : FONT, heightMultiplier: 1.35,
        decoration: s.link ? TextDecoration.Underline : TextDecoration.NoDecoration, decorationColor: Skia.Color(MARK),
        fontStyle: { weight: s.bold ? FontWeight.Bold : FontWeight.Normal, slant: s.italic ? FontSlant.Italic : FontSlant.Upright },
      })
      .addText(s.text)
      .pop();
  }
  const paragraph = builder.build();
  paragraph.layout(width);
  return paragraph;
}

// The largest type the text fits the code's square in; one that does not fit even the smallest is set in a size to read
// and scrolls.
function fit(spans: Span[], gutter = 0) {
  for (const size of SIZES) {
    const paragraph = lay(spans, size, WIDTH - gutter);
    if (paragraph.getHeight() <= SIDE - 2 * MARGIN) return { paragraph, scrolls: false, width: WIDTH - gutter, size };
  }
  return { paragraph: lay(spans, SCROLL_SIZE, SCROLL_WIDTH - gutter), scrolls: true, width: SCROLL_WIDTH - gutter, size: SCROLL_SIZE };
}

// What the touch handling can ask of a long text: move it, put it at a place, let it glide on, stop it, set it following
// the typing again, say how far it can go, and say that the bar is being held.
type Tap = (x: number, y: number) => string | true | undefined; // the address of the link under a point of the code, if any, or true if the tap opened or closed a fold
type Scroll = { by: (units: number) => void; to: (offset: number) => void; fling: (velocity: number) => void; stop: () => void; follow: () => void; max: () => number; grab: (on: boolean) => void };

// The room left of a text that can be folded, for the arrows that open and close its blocks.
const GUTTER = 36;

const chevron = (up: boolean) => {
  const p = Skia.Path.Make();
  p.moveTo(-40, up ? 20 : -20); p.lineTo(0, up ? -20 : 20); p.lineTo(40, up ? 20 : -20);
  return p;
};
const sideways = () => {
  const p = Skia.Path.Make();
  p.moveTo(-20, -40); p.lineTo(20, 0); p.lineTo(-20, 40);
  return p;
};
const CHEVRONS = { up: chevron(true), down: chevron(false), right: sideways() };

// The line of `paragraph` that the `upTo`th character is on.
function lineOf(paragraph: SkParagraph, upTo: number) {
  const lines = paragraph.getLineMetrics(), found = lines.findIndex(l => upTo <= l.endIncludingNewline);
  const last = found < 0 ? lines.length - 1 : found;
  return { lines, last, line: lines[last] };
}

// A text, typed out at the cursor in the largest type that fits the code's square. One that is longer is a tall
// sheet seen through the square and scrolled with a finger: the window follows the typing, until you scroll it yourself
// (a double tap sets it going again), and when it is all here it rests at the top. What the sender cut into pieces
// is laid out as it has arrived from the beginning on.
function Words({ item, spans: whole, folding, scroller, taps }: { item: Item; spans: Span[]; folding: Folding | null; scroller: RefObject<Scroll | null>; taps: RefObject<Tap | null> }) {
  const spans = folding ? folding.shown.spans : whole, gutter = folding ? GUTTER : 0, left = MARGIN + gutter;
  const plain = useMemo(() => shown(spans), [spans]);
  const { paragraph, scrolls, width, size } = useMemo(() => fit(spans, gutter), [spans, gutter]);
  const height = paragraph.getHeight();
  const maxOffset = scrolls ? Math.max(0, height + 2 * MARGIN - FULL) : 0;
  const finished = complete(item);
  const run = useRef({ settled: false, typed: 0, offset: 0, manual: false, still: false, velocity: 0, grab: false, blink: true, ticks: 0, known: 0, deadline: 0 }).current;
  const now = useRef({ plain, paragraph, maxOffset, scrolls, finished });
  now.current = { plain, paragraph, maxOffset, scrolls, finished };
  const [, redraw] = useState(0);

  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(still => { run.still = still; }); }, []);
  useEffect(() => {
    if (!scrolls) { scroller.current = null; return; }
    const put = (offset: number) => { run.offset = Math.max(0, Math.min(maxOffset, offset)); run.manual = true; redraw(n => n + 1); };
    scroller.current = {
      by: units => { run.velocity = 0; put(run.offset + units); },
      to: offset => { run.velocity = 0; put(offset); },
      fling: velocity => { run.velocity = Math.max(-6, Math.min(6, velocity)); run.manual = true; },
      stop: () => { run.velocity = 0; },
      follow: () => { run.manual = false; run.velocity = 0; },
      max: () => maxOffset,
      grab: on => { run.grab = on; redraw(n => n + 1); },
    };
    return () => { scroller.current = null; };
  }, [scrolls, maxOffset]);

  useEffect(() => {
    const timer = setInterval(() => {
      const { plain, paragraph, maxOffset, scrolls, finished } = now.current;
      let changed = false;
      // A text that is whole and typed out is shown at once when a fold changes what there is of it.
      if (run.settled && plain.length !== run.known) { run.typed = plain.length; changed = true; }
      if (run.offset > maxOffset) { run.offset = maxOffset; changed = true; }
      // However much arrives at once, it is all typed within a second of arriving.
      if (plain.length > run.known) run.deadline = Date.now() + LAG;
      run.known = plain.length;
      if (run.typed < plain.length) {
        run.typed = run.still ? plain.length : run.typed + typedStep(plain.length - run.typed, run.deadline - Date.now());
        changed = true;
      } else if (run.typed > plain.length) { run.typed = plain.length; changed = true; }
      const typing = run.typed < plain.length || !finished;
      run.settled = !typing;
      if (typing && ++run.ticks % 17 === 0) { run.blink = !run.blink; changed = true; }
      if (scrolls && !run.manual) {
        let goal = 0;
        if (typing && run.typed > 0) { // keep the line being typed in the lower part of the window
          const { line } = lineOf(paragraph, run.typed);
          goal = Math.max(0, Math.min(maxOffset, MARGIN + line.baseline + line.descent - FULL * 0.7));
        }
        const gap = goal - run.offset;
        if (Math.abs(gap) > 0.5) { run.offset += gap * 0.2; changed = true; } else if (gap) { run.offset = goal; changed = true; }
      }
      if (run.velocity) { // a flick going on: slowing down, and stopping at an end
        const g = glide(run.velocity, 30), was = run.offset;
        run.offset = Math.max(0, Math.min(maxOffset, run.offset + g.move));
        run.velocity = run.offset === was || run.offset === 0 || run.offset === maxOffset ? 0 : g.velocity;
        changed = true;
      }
      if (changed) redraw(n => n + 1);
    }, TICK);
    return () => clearInterval(timer);
  }, []);

  taps.current = null;
  if (!plain || run.typed <= 0) return null;
  const typing = run.typed < plain.length || !finished, upTo = Math.min(run.typed, plain.length);
  const { lines, last, line } = lineOf(paragraph, upTo);
  const end = paragraph.getRectsForRange(line.startIndex, Math.max(line.startIndex, upTo)).reduce((x, r) => Math.max(x, r.x + r.width), 0);
  const y = scrolls ? -EDGE + MARGIN - run.offset : (SIDE - height) / 2;
  // The link, if any, under a point of the code: one of the typed text, and on the words themselves.
  taps.current = (px, py) => {
    const here = paragraph.getGlyphPositionAtCoordinate(px - left, py - y);
    for (const at of [here, here - 1]) {
      const found = at < upTo ? linkAt(spans, at) : null;
      if (found && paragraph.getRectsForRange(found.start, Math.min(found.end, upTo)).some(r => px - left >= r.x - 8 && px - left <= r.x + r.width + 8 && py - y >= r.y - 8 && py - y <= r.y + r.height + 8)) return found.href;
    }
    // On a line that opens a block, anywhere on it: the block folds or opens.
    if (folding && finished && px >= MARGIN - 20 && py - y >= 0 && py - y <= height) {
      let row = 0;
      for (let lo = 0, hi = folding.shown.starts.length - 1; lo <= hi;) { const mid = (lo + hi) >> 1; if (folding.shown.starts[mid] <= here) { row = mid; lo = mid + 1; } else hi = mid - 1; }
      const r = folding.shown.rows[row];
      if (r && r.fold >= 0) { folding.toggle(r.line); return true; }
    }
    return undefined;
  };
  // Where each line's band begins: the bands meet exactly, so that nothing shows between them.
  const edge = (i: number) => i <= 0 ? -EDGE : i >= lines.length ? y + lines[lines.length - 1].baseline + lines[lines.length - 1].descent + 10
    : (y + lines[i - 1].baseline + lines[i - 1].descent + y + lines[i].baseline - lines[i].ascent) / 2;
  const band = (path: ReturnType<typeof Skia.Path.Make>, more: number) => {
    if (last > 0) path.addRect(Skia.XYWHRect(-EDGE, -EDGE, FULL, edge(last) + EDGE));
    path.addRect(Skia.XYWHRect(-EDGE, edge(last), typing ? EDGE + MARGIN + end + more : FULL, edge(last + 1) - edge(last)));
    return path;
  };
  const back = typing ? band(Skia.Path.Make(), 24) : null, ink = typing ? band(Skia.Path.Make(), 2) : null;
  return (
    <>
      {back ? <Path path={back} color={BACK} /> : <Rect x={-EDGE} y={-EDGE} width={FULL} height={FULL} color={BACK} />}
      <Group clip={ink ?? Skia.XYWHRect(-EDGE, -EDGE, FULL, FULL)}>
        <Paragraph paragraph={paragraph} x={left} y={y} width={width} />
        {folding && folding.shown.rows.map((r, i) => {
          if (r.fold < 0) return null;
          const at = folding.shown.starts[i], k = lines.findIndex(l => at >= l.startIndex && at < l.endIncludingNewline), m = lines[k < 0 ? lines.length - 1 : k];
          return (
            <Group key={i} transform={[{ translateX: MARGIN + GUTTER / 2 - 4 }, { translateY: y + m.baseline - m.ascent * 0.45 }, { scale: size / 176 }]}>
              <Path path={folding.closed.has(r.line) ? CHEVRONS.right : CHEVRONS.down} style="stroke" strokeWidth={13} strokeCap="round" strokeJoin="round" color={INK} opacity={0.75} />
            </Group>
          );
        })}
        {paragraph.getRectsForPlaceholders().flatMap(({ rect }, k) =>
          Array.from({ length: Math.max(1, Math.round(rect.height / (size * LINE))) }, (_, row) => (
            <RoundedRect key={`${k}-${row}`} x={left + rect.x} y={y + rect.y + row * size * LINE + size * 0.35} width={rect.width * BAR_WIDTHS[row % BAR_WIDTHS.length]}
              height={size * 0.4} r={size * 0.2} color={INK} opacity={0.14} />
          )))}
      </Group>
      {typing && run.blink && <Rect x={MARGIN + end + 6} y={y + line.baseline - line.ascent + 8} width={9} height={line.height - 16} color={MARK} />}
      {maxOffset > 0 && <ScrollBar offset={run.offset} max={maxOffset} held={run.grab} />}
    </>
  );
}

// The bar of a long text: a track with a thumb that shows where the window is, an arrow at each end that is
// bright when there is more that way, and wider while it is held.
function ScrollBar({ offset, max, held }: { offset: number; max: number; held: boolean }) {
  const t = thumb(offset, max, FULL, BAR), width = held ? 26 : 12;
  const arrow = (up: boolean) => (
    <Group transform={[{ translateX: BAR.x }, { translateY: up ? BAR.up : BAR.down }, { scale: 0.6 }]}>
      <Path path={up ? CHEVRONS.up : CHEVRONS.down} style="stroke" strokeWidth={13} strokeCap="round" strokeJoin="round" color={INK}
        opacity={(up ? offset > 1 : offset < max - 1) ? 1 : 0.25} />
    </Group>
  );
  return (
    <>
      <RoundedRect x={BAR.x - 6} y={BAR.top} width={12} height={BAR.bottom - BAR.top} r={6} color="#EEF3F61F" />
      <RoundedRect x={BAR.x - width / 2} y={t.from} width={width} height={t.to - t.from} r={width / 2} color={held ? MARK : '#EEF3F699'} />
      {arrow(true)}
      {arrow(false)}
    </>
  );
}

// ---- Sound ------------------------------------------------------------------------------------

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

function label(text: string, align: TextAlign) {
  const p = Skia.ParagraphBuilder.Make({ textAlign: align })
    .pushStyle({ color: Skia.Color('#9AAAB6'), fontSize: 64, fontFamilies: FONT })
    .addText(text)
    .build();
  p.layout(SIDE - 2 * MARGIN);
  return p;
}

// A clip: its picture, in the middle of the code's square and as large as fits, and under it a strip. When the clip has sound, the strip is
// the sound's wave, drawn like the sound view's (the seconds that have arrived, the ones played, an amber dot for one missing between seconds
// that have come); when it has none, a cell for each second. Before a picture has been decoded it is the poster from the header.
function Clip({ item: raw, at, image }: { item: Item; at: number; image: SkImage | null }) {
  const item = soundView(raw), holes = soundHoles(raw), n = item.parts.length || 1, wave = raw.header.wave;
  const poster = useMemo(() => (raw.header.content.length ? Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(raw.header.content)) : null), [raw.id, raw.header.content.length]);
  const pic = image ?? poster, now = Math.floor(at / GROUP_MS);
  const room = SIDE - 150, cell = FULL / n;
  const scale = pic ? Math.min(SIDE / pic.width(), room / pic.height()) : 0;
  const w = pic ? pic.width() * scale : 0, h = pic ? pic.height() * scale : 0;
  const bars = wave.length, column = FULL / (bars || 1), share = Math.min(1, at / (n * GROUP_MS));
  const shape = bars ? waveShape(item.parts.map(Boolean), bars, n * GROUP_MS, GROUP_MS, holes, soundClarity(raw)) : null;
  const centre = SIDE - 70, faint = (c: number) => 0.35 + 0.65 * c, thin = (c: number) => 0.42 + 0.58 * c;
  const picture = pic && <Image image={pic} x={(SIDE - w) / 2} y={(room - h) / 2 + 20} width={w} height={h} fit="fill" />;
  if (shape) return (
    <>
      <Rect x={-EDGE} y={-EDGE} width={FULL} height={FULL} color={BACK} />
      {picture}
      {shape.columns.map(i => {
        const tall = 14 + ((wave[i] ?? 0) / 255) * 96, wide = column * 0.64 * thin(shape.clear[i]);
        return <Rect key={i} x={-EDGE + i * column + (column - wide) / 2} y={centre - tall / 2} width={wide} height={tall}
          opacity={faint(shape.clear[i])} color={(i + 0.5) / bars <= share ? MARK : '#EEF3F6AA'} />;
      })}
      {shape.dots.map(i => <Circle key={`h${i}`} cx={-EDGE + (i + 0.5) * column} cy={centre} r={Math.max(5, column * 0.5)} color={AMBER_DOT} />)}
      {at > 0 && <Rect x={-EDGE + share * FULL - 4} y={centre - 60} width={8} height={120} color={MARK} />}
    </>
  );
  const dotted = new Set(holes);
  return (
    <>
      <Rect x={-EDGE} y={-EDGE} width={FULL} height={FULL} color={BACK} />
      {picture}
      {item.parts.map((part, i) => {
        const x = -EDGE + i * cell + 1, y = SIDE - 90;
        if (part) return <RoundedRect key={i} x={x} y={y} width={Math.max(2, cell - 2)} height={30} r={4} color={i === now ? INK : i < now ? MARK : '#EEF3F666'} />;
        return dotted.has(i)
          ? <Circle key={i} cx={x + cell / 2} cy={y + 15} r={Math.min(12, Math.max(4, cell * 0.3))} color={AMBER_DOT} />
          : <RoundedRect key={i} x={x} y={y + 12} width={Math.max(2, cell - 2)} height={6} r={3} color="#EEF3F622" />;
      })}
    </>
  );
}

function Heard({ item: raw, at }: { item: Item; at: number }) {
  const item = soundView(raw), clarity = soundClarity(raw);
  const { width: length, height: piece, wave } = item.header;
  const bars = wave.length || 1, column = FULL / bars;
  const share = length ? Math.min(1, at / length) : 0;
  // What has arrived is drawn, whether or not it has been played: the columns of every piece that is here.
  // Faint and thin where only the plainest version has come, full and solid where the best has.
  const faint = (c: number) => 0.35 + 0.65 * c, thin = (c: number) => 0.42 + 0.58 * c;
  // A second missing between seconds that have come: an empty slot with an amber dot, on the column that holds it.
  const { columns, clear, dots } = waveShape(item.parts.map(Boolean), bars, length, piece, soundHoles(raw), clarity);
  const here = new Set(columns);
  const time = useMemo(() => label(clock(at), TextAlign.Left), [clock(at)]);
  const total = useMemo(() => label(clock(length), TextAlign.Right), [length]);
  return (
    <>
      {[...columns, ...dots.filter(i => !here.has(i))].map(i => <Rect key={i} x={-EDGE + i * column} y={-EDGE} width={column + 1} height={FULL} color={BACK} />)}
      {columns.map(i => {
        const tall = 30 + ((wave[i] ?? 0) / 255) * 520;
        const wide = column * 0.64 * thin(clear[i]);
        return <Rect key={i} x={-EDGE + i * column + (column - wide) / 2} y={(SIDE - tall) / 2} width={wide} height={tall}
          opacity={faint(clear[i])} color={(i + 0.5) / bars <= share ? MARK : '#EEF3F6AA'} />;
      })}
      {dots.map(i => <Circle key={`h${i}`} cx={-EDGE + (i + 0.5) * column} cy={SIDE / 2} r={Math.max(5, column * 0.5)} color={AMBER_DOT} />)}
      {here.has(1) && <Paragraph paragraph={time} x={MARGIN} y={SIDE - 130} width={SIDE - 2 * MARGIN} />}
      {here.has(bars - 2) && <Paragraph paragraph={total} x={MARGIN} y={SIDE - 130} width={SIDE - 2 * MARGIN} />}
      {at > 0 && <Rect x={-EDGE + share * FULL - 4} y={-EDGE} width={8} height={FULL} color={MARK} />}
    </>
  );
}

// ---- Documents --------------------------------------------------------------------------------

const PAGE = 0.9 * SIDE;         // the page is drawn as large as fits in this square, in the middle of the code
const A4 = 210 / 297;            // the shape shown for a page that has not come
const LEAF_BACK = '#F4F4F0';

// One page of a document: the page drawn from the whole file once it can be, else the small picture that came with the file, else a dashed
// outline where a page that is not here yet will be. A document with no pages to show is a card with its name and size.
function Leaf({ item, page, real }: { item: Item; page: number; real: SkImage | null }) {
  const d = docOf(item), small = previewsOf(item)[page];
  const image = real ?? (small ? decode(small) : null);
  const card = useMemo(() => {
    const name = item.header.name.slice(0, 60) || 'document';
    const size = item.parts.reduce((n, p) => n + (p?.length ?? 0), 0);
    return { name: label(name, TextAlign.Center), size: label(kb(size), TextAlign.Center) };
  }, [item.id, item.got]);
  const w = image ? Math.min(PAGE, (PAGE * image.width()) / image.height()) : PAGE * A4, h = image ? w * image.height() / image.width() : PAGE;
  const x = (SIDE - w) / 2, y = (SIDE - h) / 2;
  return (
    <>
      <Rect x={-EDGE} y={-EDGE} width={FULL} height={FULL} color={BACK} />
      {image ? <Image image={image} x={x} y={y} width={w} height={h} fit="fill" />
        : d && d.pages > 0 ? (
          <Rect x={x} y={y} width={w} height={h} color="rgba(255, 255, 255, 0.55)" style="stroke" strokeWidth={8}>
            <DashPathEffect intervals={[40, 30]} />
          </Rect>
        ) : (
          <>
            <RoundedRect x={SIDE * 0.25} y={SIDE * 0.14} width={SIDE * 0.5} height={SIDE * 0.62} r={24} color={LEAF_BACK} />
            <Paragraph paragraph={card.name} x={MARGIN} y={SIDE * 0.8} width={SIDE - 2 * MARGIN} />
            <Paragraph paragraph={card.size} x={MARGIN} y={SIDE * 0.9} width={SIDE - 2 * MARGIN} />
          </>
        )}
    </>
  );
}

const RING = 'M18 2 A16 16 0 1 1 17.99 2';

// What is flat on the screen beside a document laid on the code: an arrow at each side, a dot for each page (or the number of the page for a
// long document) under it, and, while the file is arriving, a ring in the corner that fills as the file does. They follow the code but do not
// tilt with it.
function Pager({ quad, item, page, count, dots, onTurn }: { quad: Quad; item: Item; page: number; count: number; dots: ('here' | 'missing')[] | null; onTurn: (step: number) => void }) {
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const left = mid(quad[0], quad[3]), right = mid(quad[1], quad[2]), foot = mid(quad[3], quad[2]);
  const whole = canSave(item);
  return (
    <>
      {count > 1 && (
        <>
          <Pressable onPress={() => onTurn(-1)} accessibilityRole="button" accessibilityLabel="Previous page" disabled={page <= 0} style={[styles.arrow, { left: left.x - 6, top: left.y - 20, opacity: page <= 0 ? 0.3 : 1 }]}>
            <SymbolView name={icons.back} size={24} tintColor="#fff" />
          </Pressable>
          <Pressable onPress={() => onTurn(1)} accessibilityRole="button" accessibilityLabel="Next page" disabled={page >= count - 1} style={[styles.arrow, { left: right.x - 34, top: right.y - 20, opacity: page >= count - 1 ? 0.3 : 1 }]}>
            <SymbolView name={icons.chevron} size={24} tintColor="#fff" />
          </Pressable>
          <View pointerEvents="none" style={[styles.dots, { left: foot.x - 100, top: foot.y + 14 }]}>
            {dots ? dots.map((state, i) => (
              <View key={i} style={[styles.dot, { backgroundColor: i === page ? '#fff' : 'transparent', borderColor: '#fff', opacity: state === 'here' ? 1 : 0.4 }]} />
            )) : <Text style={styles.count}>{page + 1} / {count}</Text>}
          </View>
        </>
      )}
      {!whole && (
        <View pointerEvents="none" style={[styles.ring, { left: quad[1].x - 40, top: quad[1].y + 4 }]}>
          <Canvas style={{ width: 36, height: 36 }}>
            <Path path={RING} color="rgba(255, 255, 255, 0.25)" style="stroke" strokeWidth={4} />
            <Path path={RING} color="#FFFFFF" style="stroke" strokeWidth={4} strokeCap="round" end={fileProgress(item)} />
          </Canvas>
        </View>
      )}
    </>
  );
}
