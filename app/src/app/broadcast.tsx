// Broadcast: what was picked or shared, as an endless stream of QR codes, until stopped. One slider
// sets how many codes a second are shown, the other how much each one holds. What fits in one code
// is shown as that code, held still.
import * as Brightness from 'expo-brightness';
import { useKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { QrCode } from '../components/QrCode.tsx';
import { Slider } from '../components/Slider.tsx';
import { Caption, RoundButton, icons, kb } from '../components/ui.tsx';
import { engine, type Encoder } from '../lib/engine.ts';
import { outgoing } from '../lib/outbox.ts';

// Codes per second, and bytes per code. Both start at their highest.
const SPEEDS = [4, 6, 8, 10, 12, 15];
const BLOCKS = [250, 400, 550, 700];
const MAX_BLOCKS = 4096; // the protocol's limit on how many parts a file is cut into

const stop = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Broadcast() {
  useKeepAwake();
  const inset = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const [content] = useState(outgoing);
  const [speed, setSpeed] = useState(SPEEDS.length - 1);
  const [block, setBlock] = useState(BLOCKS[BLOCKS.length - 1]);
  const [dragged, setDragged] = useState<number | null>(null); // the density under the finger
  const { enc, error } = useMemo<{ enc?: Encoder; error?: string }>(() => {
    if (!content) return { error: 'Nothing to broadcast.' };
    try {
      return { enc: engine.encoder(content, block) };
    } catch (e) {
      return { error: `Cannot broadcast this: ${(e as Error).message}.` };
    }
  }, [content, block]);
  // Only densities that make different codes: a large file cannot be cut into small parts, and what
  // already fits in one code looks the same at any higher density.
  const blocks = BLOCKS.filter((b, i) => enc && b * MAX_BLOCKS >= enc.len && (i === 0 || BLOCKS[i - 1] < enc.len));
  const fixed = blocks.length < 2;
  const density = dragged ?? Math.min(blocks.length - 1, blocks.filter(b => b < block).length);
  const perSecond = useRef(SPEEDS[speed]);
  perSecond.current = SPEEDS[speed];
  // Symbols are numbered from a random start, so that restarting adds to what a receiver has.
  const [first] = useState(() => (Math.random() * 0x80000000) >>> 0);
  const [tick, setTick] = useState(0);
  const still = enc?.n === 1, at = still ? first : (first + tick) >>> 0;
  const pixels = useMemo(() => enc?.code(at), [enc, at]);

  // Each code has a time it is due, checked at every screen refresh: a timer would only fire on a
  // refresh too, and its delays would add up. The 8 ms is half a refresh of slack.
  useEffect(() => {
    if (still) return;
    let due: number | undefined, frame = requestAnimationFrame(function step(now) {
      due ??= now;
      if (now + 8 >= due) {
        setTick(t => t + 1);
        due = Math.max(due + 1000 / perSecond.current, now);
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [still]);

  useEffect(() => { // full brightness while broadcasting, restored afterwards
    let before: number | undefined;
    Brightness.getBrightnessAsync().then(b => { before = b; return Brightness.setBrightnessAsync(1); }).catch(() => {});
    return () => { if (before !== undefined) Brightness.setBrightnessAsync(before).catch(() => {}); };
  }, []);

  // As wide as fits, leaving room below for the sliders and Stop. The sliders hug the code and are
  // about as wide as its squares, which leave a white margin around themselves.
  const size = Math.min(width - 16, height - inset.top - inset.bottom - 270), track = size * 0.9;

  return (
    <View style={{ flex: 1, backgroundColor: '#fff', paddingTop: inset.top, paddingBottom: inset.bottom + 16, paddingHorizontal: 8 }}>
      <StatusBar style="dark" />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
          {pixels && <QrCode pixels={pixels} size={size} />}
        </View>
        {/* A still code has no speed. Its slider keeps its place, so that nothing jumps. */}
        <View style={[row, { width: track, opacity: still ? 0 : 1 }]} pointerEvents={still ? 'none' : 'auto'}
          accessibilityElementsHidden={still} importantForAccessibility={still ? 'no-hide-descendants' : 'auto'}>
          <SymbolView name={icons.slow} size={22} tintColor={grey} />
          <Slider label="Speed" valueText={`${SPEEDS[speed]} codes a second`} steps={SPEEDS.length} value={speed} onChange={setSpeed} />
          <SymbolView name={icons.fast} size={22} tintColor={grey} />
        </View>
        {!fixed && (
          <View style={[row, { width: track }]}>
            <Squares across={3} />
            <Slider label="Density" valueText={`${blocks[density]} bytes a code`} steps={blocks.length} value={density}
              onChange={setDragged} onDone={i => { setDragged(null); setBlock(blocks[i]); }} />
            <Squares across={5} />
          </View>
        )}
        <Caption color={grey} size={15}>
          {content && enc ? `${content.name} · ${kb(content.bytes.length)}` : error}
        </Caption>
      </View>
      <RoundButton icon="stop" title="Stop" color="#14212B" onPress={stop} />
    </View>
  );
}

const grey = '#55616B';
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
