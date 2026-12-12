// Broadcast: what was picked or shared, as an endless stream of QR codes, until stopped. One slider
// sets how many codes a second are shown, the other how much each one holds. What fits in one code
// is shown as that code, held still.
import * as Brightness from 'expo-brightness';
import { useKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { PixelRatio, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SkImage } from '@shopify/react-native-skia';
import { Back } from '../components/Back.tsx';
import { Greeters } from '../components/Greeters.tsx';
import { QrCode, codeImage } from '../components/QrCode.tsx';
import { Said } from '../components/Said.tsx';
import { drawnSize } from '../lib/codesize.ts';
import { around, dimOf } from '../lib/dim.ts';
import { Slider } from '../components/Slider.tsx';
import { useSending } from '../components/useFeedback.ts';
import { useHello } from '../components/useHello.ts';
import { Caption, RoundButton, icons, kb } from '../components/ui.tsx';
import keys from '../../modules/steganoscope-keys';
import { engine, type EngineSigning, type Sender } from '../lib/engine.ts';
import { vouched } from '../lib/signing.ts';
import { outgoing } from '../lib/outbox.ts';
import { SPEEDS, START_SPEED, marks, offered, over, startBlock } from '../lib/notches.ts';
import { soundSpare } from '../lib/spare.ts';
import { approx, heavy, seconds } from '../lib/leadtime.ts';
import { isDocument } from '../lib/documents.ts';
import { Pacing } from '../lib/pacing.ts';
import { Recent } from '../lib/recent.ts';
import { SendLog } from '../lib/sendlog.ts';
import { videoMs } from '../lib/videorungs.ts';

// Spare sent, in per cent: about a fifth of the codes are missed by a real camera at the faster speeds. A quarter
// of it goes in a unit's own turn and the rest among the codes of the group after (native/core/stream.hpp).
// Sound gets more, since a piece that comes late stalls it, but no more than the channel has room for beyond the sound
// itself: it follows the sliders (lib/spare.ts).
const REPAIR = 40;

const stop = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Broadcast() {
  useKeepAwake();
  const inset = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const [content] = useState(outgoing);
  const [speed, setSpeed] = useState(SPEEDS.indexOf(START_SPEED));
  const total = useMemo(() => content?.segments.reduce((n, s) => n + s.length, 0) ?? 0, [content]);
  const [block, setBlock] = useState(() => startBlock(total));
  // Sound is heard as it arrives: `width` is its length in milliseconds. A clip is sent the same way, a second of picture and sound
  // at a time, its length found from its groups.
  const clip = !!content?.mime.startsWith('video/'), sound = !!content?.mime.startsWith('audio/') || clip;
  const ms = !content ? 0 : clip ? videoMs(content.levels, content.segments.length) : content.width, bytesPerSecond = ms > 0 ? total / (ms / 1000) : 0;
  // The phone's key vouches for the transfer before it starts, which takes a moment; a phone that cannot (no secure
  // hardware, or no key module in this build) broadcasts unsigned. `undefined`: still deciding.
  const [signing, setSigning] = useState<EngineSigning | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    let reason = '';
    vouched(() => engine.signing(), keys ?? null, r => { reason = r; }).then(s => {
      if (!live) return;
      SendLog.note('signing', s ? 1 : 0, reason);
      setSigning(s);
    });
    return () => { live = false; };
  }, []);
  const { sender, error } = useMemo<{ sender?: Sender; error?: string }>(() => {
    if (!content) return { error: 'Nothing to broadcast.' };
    if (signing === undefined) return {};
    try {
      return { sender: engine.sender(content, sound ? soundSpare(SPEEDS[speed], block, bytesPerSecond) : REPAIR, signing) };
    } catch (e) {
      return { error: `Cannot broadcast this: ${(e as Error).message}.` };
    }
  }, [content, signing]);
  const blocks = sender ? offered(total) : [];
  const fixed = blocks.length < 2;
  const density = Math.min(blocks.length - 1, blocks.filter(b => b < block).length);
  // A long broadcast is marked, with about how long, as the sliders are moved; nothing stops it.
  const bytesPerCode = blocks[density] ?? block, long = !!sender && heavy(total, SPEEDS[speed], bytesPerCode);
  const tooMuch = over(SPEEDS[speed], bytesPerCode);
  const takes_s = seconds(total, SPEEDS[speed], bytesPerCode), takes = approx(takes_s);
  const perSecond = useRef(SPEEDS[speed]), perCode = useRef(block);
  perSecond.current = SPEEDS[speed];
  perCode.current = block;
  const still = !!sender && sender.still(block);
  const recent = useRef(new Recent()).current; // the codes shown, for checking what a reading phone says it read
  // The code on the screen: swapped in without the screen being rebuilt, `side` modules across.
  const current = useSharedValue<SkImage | null>(null);
  const [side, setSide] = useState(0), sideNow = useRef(0);
  const show = (pixels: Uint8Array) => {
    const n = Math.sqrt(pixels.length);
    if (n !== sideNow.current) { sideNow.current = n; setSide(n); }
    current.value = codeImage(pixels, n);
  };

  // For the send log: what opened, the settings in use, and when it stopped.
  useEffect(() => { if (content) SendLog.note('start', total, content.segments.length, content.mime); return () => SendLog.note('stop'); }, []);
  useEffect(() => { SendLog.note('settings', SPEEDS[speed], block); }, [speed, block]);
  useEffect(() => { if (sound) sender?.setRepair(soundSpare(SPEEDS[speed], block, bytesPerSecond)); }, [speed, block, sender]);

  // A code at a time, each drawn once. One that is all there is stays as it is. The next code is made right after
  // one is shown, so that when its turn comes it only has to be swapped in.
  useEffect(() => {
    if (!sender) return;
    const make = () => {
      const from = Date.now();
      const pixels = sender.code(perCode.current);
      recent.note(sender.lastText(), Date.now());
      return { pixels, ms: Date.now() - from };
    };
    show(make().pixels);
    if (still) return;
    let drawn = 0, next = make();
    const pacing = new Pacing();
    const count = setInterval(() => { // what the last second was like
      SendLog.note('sent', drawn);
      drawn = 0;
      const pace = pacing.flush(1000 / perSecond.current);
      SendLog.note('pace', pace.longest, pace.late, pace.slowest);
      SendLog.note('draws', pace.first, pace.count, pace.offsets);
    }, 1000);
    let due: number | undefined, frame = requestAnimationFrame(function step(now) {
      due ??= now;
      if (now + 8 >= due) {
        show(next.pixels);
        pacing.step(Date.now(), next.ms);
        drawn++;
        due = Math.max(due + 1000 / perSecond.current, now);
        next = make();
      }
      frame = requestAnimationFrame(step);
    });
    return () => { cancelAnimationFrame(frame); clearInterval(count); };
  }, [sender, still]);

  // Full brightness while broadcasting, restored afterwards. Only the code needs it: the rest of the screen is drawn under a dark layer
  // that leaves it as dim as the system had it (lib/dim.ts).
  const [system, setSystem] = useState<number | undefined>();
  useEffect(() => {
    let before: number | undefined;
    Brightness.getBrightnessAsync().then(b => { before = b; setSystem(b); return Brightness.setBrightnessAsync(1); }).catch(() => {});
    return () => { if (before !== undefined) Brightness.setBrightnessAsync(before).catch(() => {}); };
  }, []);

  // As wide as fits, leaving room below for the sliders and Stop. The sliders hug the code and are
  // about as wide as its squares, which leave a white margin around themselves.
  const size = Math.min(width - 16, height - inset.top - inset.bottom - 270), track = size * 0.9;
  // The creatures of the phones that greeted walk in the free ground, never over the code, its sliders or Stop (which would
  // disturb the transfer); where those are measured.
  const hello = useHello(false);
  // Reading phones can say, by sound, how it is going; the sliders follow what they ask for (never past what was set here).
  const [ghosted, setGhosted] = useState({ speed: 0, density: 0 }); // when a reading phone last moved each slider
  const feedback = useSending({
    sender, recent, still, pieces: content?.segments.length ?? 0, loop: takes_s,
    speed, density, hello,
    levels: (s, d) => {
      const now = Date.now();
      setGhosted(g => ({ speed: s !== speed ? now : g.speed, density: d !== density ? now : g.density }));
      setSpeed(s);
      if (blocks[d] !== undefined) setBlock(blocks[d]);
    },
  });
  const [free, setFree] = useState<{ stack: { x: number; y: number; w: number; h: number }; bottom: number } | null>(null);
  const measured = useRef({ stack: null as { x: number; y: number; w: number; h: number } | null, bottom: 0 });
  const measure = () => { if (measured.current.stack) setFree({ stack: measured.current.stack, bottom: measured.current.bottom }); };
  const onStack = (e: LayoutChangeEvent) => { const l = e.nativeEvent.layout; measured.current.stack = { x: 8 + l.x, y: inset.top + l.y, w: l.width, h: l.height }; measure(); };
  const onArea = (e: LayoutChangeEvent) => { measured.current.bottom = inset.top + e.nativeEvent.layout.height; measure(); };

  // Where the code is, as measured with the stack it sits at the top of, centred in it.
  const drawn = drawnSize(size, PixelRatio.get()), dim = dimOf(system);
  const hole = dim && free ? { x: free.stack.x + (free.stack.w - drawn) / 2, y: free.stack.y + (size - drawn) / 2, w: drawn, h: drawn } : null;
  return (
    <View style={{ flex: 1, backgroundColor: '#fff', paddingTop: inset.top, paddingBottom: inset.bottom + 16, paddingHorizontal: 8 }}>
      <StatusBar style="dark" />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onLayout={onArea}>
        <View style={{ alignItems: 'center' }} onLayout={onStack}>
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
          {side > 0 && <QrCode image={current} side={side} size={size} />}
        </View>
        {/* A still code has no speed. Its slider keeps its place, so that nothing jumps. */}
        <View style={[row, { width: track, opacity: still ? 0 : 1 }]} pointerEvents={still ? 'none' : 'auto'}
          accessibilityElementsHidden={still} importantForAccessibility={still ? 'no-hide-descendants' : 'auto'}>
          <SymbolView name={icons.slow} size={22} tintColor={grey} />
          <Slider label="Speed" valueText={`${SPEEDS[speed]} codes a second`} steps={SPEEDS.length} value={speed} onChange={i => { setSpeed(i); feedback.setUser('speed', i); }} ghost={ghosted.speed}
            zone={SPEEDS.map(s => over(s, bytesPerCode))} />
          <SymbolView name={icons.fast} size={22} tintColor={grey} />
        </View>
        {!fixed && (
          <View style={[row, { width: track }]}>
            <Squares across={3} />
            <Slider label="Density" valueText={`${blocks[density]} bytes a code`} steps={blocks.length} value={density}
              onChange={i => { setBlock(blocks[i]); feedback.setUser('density', i); }} ghost={ghosted.density} zone={blocks.map(b => over(SPEEDS[speed], b))} />
            <Squares across={5} />
          </View>
        )}
        {content && sender ? (
          <View style={[row, { gap: 6 }]} accessible accessibilityLabel={`${content.name}, ${kb(total)}${long ? `, about ${takes} to send` : ''}`}>
            <SymbolView name={icons[content.mime.startsWith('image/') ? 'photo' : content.mime.startsWith('audio/') ? 'waveform' : clip ? 'video' : isDocument(content.mime) ? 'document' : 'text']} size={22} tintColor={grey} />
            <Caption color={grey} size={15}>{kb(total)}</Caption>
            {marks(tooMuch, long).map((name, i) => (
              <SymbolView key={name} name={icons[name]} size={20} tintColor={amber} style={i === 0 ? { marginLeft: 4 } : undefined} />
            ))}
            {long && <Caption color={amberText} size={15}>≈ {takes}</Caption>}
          </View>
        ) : error ? (
          <View accessible accessibilityLabel={error}><SymbolView name={icons.warning} size={28} tintColor={grey} /></View>
        ) : null}
        </View>
      </View>
      <Greeters roster={hello.roster} says={feedback.say} place={free ? { width, height: free.bottom, avoid: free.stack, top: inset.top } : null} />
      {/* What the reading phone just said, above the code and never over it. */}
      {free && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: Math.max(inset.top + 4, free.stack.y - 64), alignItems: 'center' }}><Said say={feedback.say} plate={false} ink={grey} /></View>}
      <View style={{ position: 'absolute', left: 16, top: inset.top + 8 }}><Back color={grey} /></View>
      <RoundButton icon="stop" title="Stop" onPress={stop} />
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {around({ width, height }, hole).map((r, i) => (
          <View key={i} style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, backgroundColor: `rgba(0,0,0,${dim})` }} />
        ))}
      </View>
    </View>
  );
}

const grey = '#55616B', amber = '#F5A524', amberText = '#B87400';
const row = { flexDirection: 'row', alignItems: 'center', gap: 10 } as const;

// The density icons: a checkerboard of few large squares, and one of many small squares.
function Squares({ across }: { across: number }) {
  return (
    <View style={{ width: 22, height: 22, flexDirection: 'row', flexWrap: 'wrap' }}>
      {Array.from({ length: across * across }, (_, i) => (
        <View key={i} style={{ width: 22 / across, height: 22 / across, backgroundColor: i % 2 ? 'transparent' : grey }} />
      ))}
    </View>
  );
}
