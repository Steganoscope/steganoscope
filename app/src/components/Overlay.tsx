// What is arriving, drawn onto the code it comes from, in perspective: the code turns into the content.
// A picture prints over it strip by strip, text takes it over at the cursor (a long text is a tall
// sheet that scrolls under the code's square, filling in as it arrives), sound from left to right as it
// plays. Everything is drawn on a square of SIDE units that is then laid onto the code.
import { Canvas, Group, Image, Paragraph, Path, Rect, RoundedRect, Skia, TextAlign, type SkImage, type SkParagraph } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, ActivityIndicator, PanResponder, Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { picture } from '../lib/pictures.ts';
import { MuteButton, PauseButton } from './Controls.tsx';
import { between, homography, type Quad } from '../lib/quad.ts';
import { complete, type Item } from '../lib/receive.ts';
import { nearestReady } from '../lib/playorder.ts';
import { join, wrapLines } from '../lib/segments.ts';

const SIDE = 1000, EDGE = 50; // the code, and the white margin around it that the content covers too
const FULL = SIDE + 2 * EDGE;
const BACK = '#12293A', INK = '#EEF3F6', MARK = '#7FC0E8';

type Sound = { at: number; waiting: boolean; seek: (piece: number) => void };
type Props = { item: Item; target: RefObject<Quad | null>; visible: boolean; sound: Sound; muted: boolean; paused: boolean; onMute: () => void; onPause: () => void };

export function Overlay({ item, target, visible, sound, muted, paused, onMute, onPause }: Props) {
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
  const { mime, width, strip } = item.header;
  const scroller = useRef<Scroll | null>(null); // set by a text that scrolls
  const scrolls = mime.startsWith('text/') && strip > 0;
  const here = useRef<Quad | null>(null);
  here.current = quad;
  // A finger moving up or down over the code scrolls a long text, the length of the code's own side
  // for the code's side on the screen.
  const pan = useMemo(() => {
    let last = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { last = 0; },
      onPanResponderMove: (_, g) => {
        const q = here.current, side = q ? Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y) : 0;
        if (side > 20) scroller.current?.(-(g.dy - last) * (SIDE / side));
        last = g.dy;
      },
    });
  }, []);
  // A finger moving left or right over the code moves the sound; it lands on the start of a piece that has
  // arrived (nearest to where the finger stops).
  const [dragAt, setDragAt] = useState<number | null>(null);
  const live = useRef({ item, sound, at: 0 });
  live.current = { item, sound, at: live.current.at };
  const seekPan = useMemo(() => {
    let base = 0;
    const where = (dx: number) => {
      const q = here.current, side = q ? Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) : 0, { item: it, sound: sd } = live.current;
      return side > 20 ? Math.max(0, Math.min(it.header.width, base + dx * (SIDE / side) / FULL * it.header.width)) : sd.at;
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { base = live.current.sound.at; live.current.at = base; },
      onPanResponderMove: (_, g) => { live.current.at = where(g.dx); setDragAt(live.current.at); },
      onPanResponderRelease: (_, g) => {
        const { item: it, sound: sd } = live.current, ms = where(g.dx);
        const to = nearestReady(it.parts, Math.min(it.parts.length - 1, Math.floor(ms / it.header.height)));
        if (to !== null) sd.seek(to);
        setDragAt(null);
      },
      onPanResponderTerminate: () => setDragAt(null),
    });
  }, []);
  const drags = mime.startsWith('audio/');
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
            <Group clip={Skia.XYWHRect(-EDGE, -EDGE, FULL, FULL)}>
              {mime.startsWith('image/') ? <Pictured key={item.id} item={item} />
                : mime.startsWith('audio/') ? <Heard key={item.id} item={item} at={dragAt ?? sound.at} />
                : <Words key={item.id} item={item} scroller={scroller} />}
            </Group>
          </Group>
        )}
      </Canvas>
      {/* What a screen reader says of it. */}
      <View accessible accessibilityLabel={mime.startsWith('image/') ? (complete(item) ? 'The received picture' : 'A picture is arriving')
        : mime.startsWith('audio/') ? `Sound, ${clock(width)} long` : `Message: ${arrived(item)}`} style={{ width: 1, height: 1 }} />
      {scrolls && <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'} {...pan.panHandlers} />}
      {drags && <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'} {...seekPan.panHandlers} />}
      {mime.startsWith('audio/') && under && (
        <View pointerEvents={visible ? 'box-none' : 'none'} style={[styles.controls, { left: under.x - 49, top: under.y - 22 }]}>
          <PauseButton paused={paused} onPress={onPause} />
          <MuteButton muted={muted} onPress={onMute} />
        </View>
      )}
      {/* Over the code the spinner needs something dark behind it to be seen. */}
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
  spinner: { position: 'absolute', width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(0, 0, 0, 0.6)', alignItems: 'center', justifyContent: 'center' },
});

// ---- Pictures ---------------------------------------------------------------------------------

function Pictured({ item }: { item: Item }) {
  const { width, height, parts } = picture(item), moving = useMoving(item);
  if (!parts.length) return null;
  const scale = Math.min(SIDE / width, SIDE / height), w = width * scale;
  const left = (SIDE - w) / 2, top = (SIDE - height * scale) / 2;
  const { strip } = item.header;
  if (strip === 0)
    return (
      <>
        <Rect x={-EDGE} y={-EDGE} width={FULL} height={FULL} color={BACK} />
        <Image image={moving ?? parts[0].image} x={left} y={top} width={w} height={height * scale} fit="fill" />
      </>
    );
  const rows = parts.map(p => ({ ...p, from: top + p.y * scale, to: top + (p.y + p.height) * scale }));
  return (
    <>
      {/* The code gives way a row at a time, with the bands above and below a wide picture. */}
      {rows.map(p => {
        const from = p.y === 0 ? -EDGE : p.from, to = p.y + p.height >= height ? SIDE + EDGE : p.to;
        return <Rect key={p.y} x={-EDGE} y={from} width={FULL} height={to - from + 1} color={BACK} />;
      })}
      {rows.map(p => <Image key={p.y} image={p.image} x={left} y={p.from} width={w} height={p.to - p.from + 1} fit="fill" />)}
      {!complete(item) && <Rect x={-EDGE} y={top + Math.min(height, (item.latest + 1) * strip) * scale - 4} width={FULL} height={8} color={MARK} />}
    </>
  );
}

// The current frame of a picture that moves (a GIF or a WebP), once it is all here; otherwise null.
function useMoving(item: Item): SkImage | null {
  const done = complete(item) && item.header.strip === 0;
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

// What has arrived from the beginning on, without gaps.
function arrived(item: Item) {
  const gap = item.parts.findIndex(p => !p);
  return new TextDecoder().decode(join((gap < 0 ? item.parts : item.parts.slice(0, gap)) as Uint8Array[]));
}

const FONT = Platform.select({ ios: ['Helvetica Neue'], default: ['sans-serif'] });
const SIZES = [150, 128, 110, 96, 84, 74, 66, 60]; // the largest that fits; a long text scrolls
const MARGIN = 40;

function layout(text: string) {
  let made;
  for (const fontSize of SIZES) {
    made = Skia.ParagraphBuilder.Make({ textAlign: TextAlign.Left })
      .pushStyle({ color: Skia.Color(INK), fontSize, fontFamilies: FONT, heightMultiplier: 1.3 })
      .addText(text)
      .build();
    made.layout(SIDE - 2 * MARGIN);
    if (made.getHeight() <= SIDE - 2 * MARGIN) break;
  }
  return made!;
}

type Scroll = (units: number) => void;

function Words({ item, scroller }: { item: Item; scroller: RefObject<Scroll | null> }) {
  return item.header.strip > 0 ? <Scrolled item={item} scroller={scroller} /> : <Whole item={item} />;
}

// A text that fits the code: all of it, in the largest type that fits, typed out at the cursor.
function Whole({ item }: { item: Item }) {
  const text = useMemo(() => arrived(item), [item]);
  const paragraph = useMemo(() => layout(text), [text]);
  const [typed, setTyped] = useState(0);
  const [blink, setBlink] = useState(true);
  const typing = typed < text.length || !complete(item);

  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(still => { if (still) setTyped(Infinity); }); }, []);
  useEffect(() => { // however much arrives at once, it takes a second or two to type
    if (typed >= text.length) return;
    const timer = setTimeout(() => setTyped(typed + Math.max(1, Math.ceil((text.length - typed) / 50))), 30);
    return () => clearTimeout(timer);
  }, [typed, text]);
  useEffect(() => {
    if (!typing) return;
    const timer = setInterval(() => setBlink(b => !b), 500);
    return () => clearInterval(timer);
  }, [typing]);

  if (!typed || !text) return null;
  const upTo = Math.min(typed, text.length), lines = paragraph.getLineMetrics();
  const found = lines.findIndex(l => upTo <= l.endIncludingNewline), last = found < 0 ? lines.length - 1 : found;
  const line = lines[last];
  const end = paragraph.getRectsForRange(line.startIndex, Math.max(line.startIndex, upTo)).reduce((x, r) => Math.max(x, r.x + r.width), 0);
  const height = paragraph.getHeight();
  const y = height <= SIDE - 2 * MARGIN ? (SIDE - height) / 2 : Math.min(MARGIN, SIDE - MARGIN - (line.baseline + line.descent));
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
        <Paragraph paragraph={paragraph} x={MARGIN} y={y} width={SIDE - 2 * MARGIN} />
      </Group>
      {typing && blink && <Rect x={MARGIN + end + 6} y={y + line.baseline - line.ascent + 8} width={9} height={line.height - 16} color={MARK} />}
    </>
  );
}

// A long text: a tall sheet of lines, taller than the code, seen through
// the code's square and scrolled with a finger. Each line has its place on the sheet; a line that has
// not arrived leaves the code showing. The window follows the typing, from where you joined to the
// end and round to the beginning, until you scroll it yourself; when it is all here it rests at the top.
const LINE_H = FULL / 6.5, TEXT_SIZE = 82, PAD = 58; // six and a half lines to the window: a cut line says it scrolls

type Face = { paragraph: SkParagraph; height: number; scale: number };

// The lines of piece `k`, laid out alone as the sender laid them out; null while it has not arrived.
function lineAt(item: Item, pieces: Map<Uint8Array, string[]>, i: number): string | null {
  const part = item.parts[Math.floor(i / item.header.strip)];
  if (!part) return null;
  let lines = pieces.get(part);
  if (!lines) pieces.set(part, lines = wrapLines(new TextDecoder().decode(part)).map(l => l.text));
  return lines[i % item.header.strip] ?? '';
}

function face(faces: Map<string, Face>, text: string): Face {
  let f = faces.get(text);
  if (!f) {
    const paragraph = Skia.ParagraphBuilder.Make({ textAlign: TextAlign.Left })
      .pushStyle({ color: Skia.Color(INK), fontSize: TEXT_SIZE, fontFamilies: FONT })
      .addText(text || ' ')
      .build();
    paragraph.layout(100000);
    f = { paragraph, height: paragraph.getHeight(), scale: Math.min(1, (FULL - 2 * PAD) / Math.max(1, paragraph.getLongestLine())) };
    faces.set(text, f);
  }
  return f;
}

const chevron = (up: boolean) => {
  const p = Skia.Path.Make();
  p.moveTo(-40, up ? 20 : -20); p.lineTo(0, up ? -20 : 20); p.lineTo(40, up ? 20 : -20);
  return p;
};
const CHEVRONS = { up: chevron(true), down: chevron(false) };

function Scrolled({ item, scroller }: { item: Item; scroller: RefObject<Scroll | null> }) {
  const { strip: per, height: total } = item.header;
  const latest = useRef(item);
  latest.current = item;
  const [, redraw] = useState(0);
  const pieces = useRef(new Map<Uint8Array, string[]>()).current;
  const faces = useRef(new Map<string, Face>()).current;
  const maxOffset = Math.max(0, total * LINE_H - FULL);
  const near = (line: number) => Math.max(0, Math.min(maxOffset, (line - 2.6) * LINE_H));
  const run = useRef({
    typed: new Set<number>(), line: -1, chars: 0, search: item.first * per, offset: near(item.first * per),
    manual: false, touched: -1e9, still: false, bar: 0,
  }).current;

  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(still => { run.still = still; }); }, []);
  useEffect(() => {
    scroller.current = units => {
      run.manual = true;
      run.offset = Math.max(0, Math.min(maxOffset, run.offset + units));
      run.touched = Date.now();
      redraw(n => n + 1);
    };
    return () => { scroller.current = null; };
  }, [maxOffset]);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = latest.current;
      let changed = false, arrived = 0;
      now.parts.forEach((p, k) => { if (p) arrived += Math.min(per, total - k * per); });
      // Type the next line that is here: from where the broadcast was when you joined, on to the end,
      // and round to the beginning. However much is waiting, it is typed in a second or two.
      let budget = run.still ? Infinity : Math.max(1, Math.ceil(((arrived - run.typed.size) * 20) / 50));
      while (budget > 0) {
        if (run.line < 0) {
          for (let k = 0; k < total; k++) {
            const i = (run.search + k) % total;
            if (!run.typed.has(i) && lineAt(now, pieces, i) !== null) { run.line = i; run.chars = 0; break; }
          }
          if (run.line < 0) break;
        }
        const text = lineAt(now, pieces, run.line) ?? '';
        const take = Math.min(budget, text.length - run.chars);
        run.chars += take; budget -= take; changed = true;
        if (run.chars < text.length) break;
        run.typed.add(run.line); run.search = run.line + 1; run.line = -1; run.chars = 0;
      }
      if (!run.manual) {
        const rest = complete(now) && run.typed.size >= total;
        const goal = rest ? 0 : near(run.line >= 0 ? run.line : run.search > 0 ? run.search - 1 : 0);
        const gap = goal - run.offset;
        if (Math.abs(gap) > 0.5) { run.offset += gap * 0.2; changed = true; } else if (gap) { run.offset = goal; changed = true; }
      }
      const age = Date.now() - run.touched, bar = age < 700 ? 1 : Math.max(0, 1 - (age - 700) / 400);
      if (bar !== run.bar) { run.bar = bar; changed = true; }
      if (changed) redraw(n => n + 1);
    }, 30);
    return () => clearInterval(timer);
  }, [total, per]);

  const top = (i: number) => -EDGE + i * LINE_H - run.offset;
  const from = Math.max(0, Math.floor(run.offset / LINE_H)), to = Math.min(total - 1, Math.ceil((run.offset + FULL) / LINE_H));
  // The sheet behind the lines that are here: neighbouring lines make one band, so no seam shows.
  const back = Skia.Path.Make();
  const drawn: { i: number; text: string; f: Face }[] = [];
  let bandFrom = -1;
  const close = (end: number) => { if (bandFrom >= 0) back.addRect(Skia.XYWHRect(-EDGE, top(bandFrom), FULL, (end - bandFrom) * LINE_H)); bandFrom = -1; };
  let caret: { x: number; y: number; height: number } | null = null, cutWidth = 0; // cutWidth: how far along the line being typed
  for (let i = from; i <= to; i++) {
    const done = run.typed.has(i), text = lineAt(latest.current, pieces, i);
    if (done && text !== null) {
      if (bandFrom < 0) bandFrom = i;
      drawn.push({ i, text, f: face(faces, text) });
    } else {
      close(i);
      if (i === run.line && text !== null) {
        const f = face(faces, text);
        const end = run.chars ? f.paragraph.getRectsForRange(0, run.chars).reduce((m, r) => Math.max(m, r.x + r.width), 0) * f.scale : 0;
        cutWidth = EDGE + PAD + end;
        caret = { x: -EDGE + PAD + end + 6, y: top(i) + (LINE_H - f.height * 0.9) / 2, height: f.height * 0.9 };
        back.addRect(Skia.XYWHRect(-EDGE, top(i), cutWidth + 28, LINE_H));
        drawn.push({ i, text, f });
      }
    }
  }
  close(to + 1);
  const lineY = (i: number, f: Face) => top(i) + (LINE_H - f.height) / 2;
  return (
    <>
      <Path path={back} color={BACK} />
      {drawn.map(({ i, f }) => {
        return (
          <Group key={i} clip={i === run.line ? Skia.XYWHRect(-EDGE, top(i), cutWidth + 2, LINE_H) : undefined}
            transform={[{ translateX: -EDGE + PAD }, { translateY: lineY(i, f) }, { scaleX: f.scale }]}>
            <Paragraph paragraph={f.paragraph} x={0} y={0} width={100000} />
          </Group>
        );
      })}
      {caret && <Rect x={caret.x} y={caret.y} width={14} height={caret.height} color={MARK} />}
      {run.bar > 0 && (
        <Group opacity={run.bar}>
          {run.offset > 1 && <Chevron up y={-EDGE + 80} />}
          {run.offset < maxOffset - 1 && <Chevron up={false} y={SIDE + EDGE - 80} />}
        </Group>
      )}
    </>
  );
}

// A small arrow on a dark pill that shows which way more is to be had.
function Chevron({ up, y }: { up: boolean; y: number }) {
  return (
    <Group transform={[{ translateX: SIDE / 2 }, { translateY: y }]}>
      <RoundedRect x={-96} y={-53} width={192} height={106} r={53} color="#12293AEE" />
      <Path path={up ? CHEVRONS.up : CHEVRONS.down} style="stroke" strokeWidth={13} strokeCap="round" strokeJoin="round" color={INK} />
    </Group>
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

function Heard({ item, at }: { item: Item; at: number }) {
  const { width: length, height: piece, wave } = item.header;
  const bars = wave.length || 1, column = FULL / bars;
  const share = length ? Math.min(1, at / length) : 0;
  // What has arrived is drawn, whether or not it has been played: the columns of every piece that is here.
  const columns: number[] = [];
  const per = length && piece ? (piece / length) * bars : bars; // columns in one piece
  item.parts.forEach((part, k) => {
    if (!part) return;
    const from = Math.floor(k * per), to = k === item.parts.length - 1 ? bars : Math.min(bars, Math.floor((k + 1) * per));
    for (let i = from; i < to; i++) columns.push(i);
  });
  const here = new Set(columns);
  const time = useMemo(() => label(clock(at), TextAlign.Left), [clock(at)]);
  const total = useMemo(() => label(clock(length), TextAlign.Right), [length]);
  return (
    <>
      {columns.map(i => <Rect key={i} x={-EDGE + i * column} y={-EDGE} width={column + 1} height={FULL} color={BACK} />)}
      {columns.map(i => {
        const tall = 30 + ((wave[i] ?? 0) / 255) * 520;
        return <Rect key={i} x={-EDGE + i * column + column * 0.18} y={(SIDE - tall) / 2} width={column * 0.64} height={tall}
          color={(i + 0.5) / bars <= share ? MARK : '#EEF3F6AA'} />;
      })}
      {here.has(1) && <Paragraph paragraph={time} x={MARGIN} y={SIDE - 130} width={SIDE - 2 * MARGIN} />}
      {here.has(bars - 2) && <Paragraph paragraph={total} x={MARGIN} y={SIDE - 130} width={SIDE - 2 * MARGIN} />}
      {at > 0 && <Rect x={-EDGE + share * FULL - 4} y={-EDGE} width={8} height={FULL} color={MARK} />}
    </>
  );
}
