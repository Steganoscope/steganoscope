// Broadcast: what was picked or shared, as an endless stream of QR codes, until stopped.
import * as Brightness from 'expo-brightness';
import { useKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { QrCode } from '../components/QrCode.tsx';
import { Button, kb } from '../components/ui.tsx';
import { engine, type Encoder } from '../lib/engine.ts';
import { outgoing } from '../lib/outbox.ts';

const BLOCK = 700, PER_SECOND = 15; // bytes per code, codes per second

const stop = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Broadcast() {
  useKeepAwake();
  const inset = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const [content] = useState(outgoing);
  const [{ enc, error }] = useState<{ enc?: Encoder; error?: string }>(() => {
    if (!content) return { error: 'Nothing to send.' };
    try {
      return { enc: engine.encoder(content, BLOCK) };
    } catch (e) {
      return { error: `Cannot send this: ${(e as Error).message}.` };
    }
  });
  // Symbols are numbered from a random start, so that restarting adds to what a receiver has.
  const [first] = useState(() => (Math.random() * 0x80000000) >>> 0);
  const [tick, setTick] = useState(0);
  const pixels = useMemo(() => enc?.code((first + tick) >>> 0), [enc, first, tick]);

  // The next code is chosen by the time elapsed, checked at every screen refresh: a timer would only
  // fire on a refresh too, and its delays would add up. The 8 ms is half a refresh of slack.
  useEffect(() => {
    let start: number | undefined, frame = requestAnimationFrame(function step(now) {
      start ??= now;
      setTick(Math.floor((now - start + 8) * PER_SECOND / 1000));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => { // full brightness while broadcasting, restored afterwards
    let before: number | undefined;
    Brightness.getBrightnessAsync().then(b => { before = b; return Brightness.setBrightnessAsync(1); }).catch(() => {});
    return () => { if (before !== undefined) Brightness.setBrightnessAsync(before).catch(() => {}); };
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: '#fff', paddingTop: inset.top, paddingBottom: inset.bottom + 16, paddingHorizontal: 8, gap: 12 }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        {pixels && <QrCode pixels={pixels} size={Math.min(width - 16, height - 180)} />}
        <Text style={{ color: '#333', fontSize: 14 }}>
          {content && enc ? `${content.name} · ${kb(content.bytes.length)}` : error}
        </Text>
      </View>
      <View style={{ paddingHorizontal: 8 }}>
        <Button kind="primary" title="Stop" onPress={stop} />
      </View>
    </View>
  );
}
