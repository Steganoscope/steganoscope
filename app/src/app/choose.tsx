// Between picking a photo, a sound or a clip and broadcasting it: it in up to three levels, and how that trades off: quicker or
// sharper. A magnifier shows a detail as the chosen level will arrive, and a sound or clip can be tried for a few seconds at the level
// chosen. The middle level is what each was sent as before there was a choice.
import { router, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Back } from '../components/Back.tsx';
import { SamplePreview } from '../components/Sample.tsx';
import { useHello } from '../components/useHello.ts';
import { useSound } from '../components/useSound.ts';
import { useVideo } from '../components/useVideo.ts';
import { RoundButton, icons, kb, rounded, useColors, type Icon } from '../components/ui.tsx';
import { iconSize } from '../lib/levels.ts';
import { cannot, choose, discard, offering, watchPreparing } from '../lib/outbox.ts';

const LOUPE = 190;

// An icon and three dots, some lit: how quick or how sharp a size is.
function Dots({ icon, lit, color, faded }: { icon: Icon; lit: number; color: string; faded: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <SymbolView name={icons[icon]} size={15} tintColor={color} />
      <View style={{ flexDirection: 'row', gap: 5 }}>
        {[0, 1, 2].map(d => <View key={d} style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: d < lit ? color : faded }} />)}
      </View>
    </View>
  );
}

export default function Choose() {
  const c = useColors(), inset = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const [offer] = useState(offering);
  const [at, setAt] = useState(offer?.start ?? 0), [busy, setBusy] = useState(false);
  // A sound or clip is tried only when asked, a clip without its sound until that is asked for too; a new level starts afresh.
  const [playing, setPlaying] = useState(false), [muted, setMuted] = useState(offer?.kind === 'video');
  const item = offer && offer.kind !== 'photo' ? offer.items[at] ?? null : null;
  // The broadcast opens over this screen, which stays under it: a sample stops being played while it is.
  const focused = useIsFocused();
  // The greeting holds the phone's sound session for its microphone: while a sample is played and while it is shrunk to be sent, it stands down.
  useHello(focused);
  useSound(item, muted, focused, !playing || busy);
  const seen = useVideo(item, focused, !playing || busy);
  useEffect(() => watchPreparing(setBusy), []);
  // Leaving this screen, by any way back, discards the sizes on offer (unless another picture has replaced them).
  useEffect(() => () => { if (offering() === offer) discard(); }, [offer]);
  const back = useCallback(() => { if (busy) return; if (router.canGoBack()) router.back(); else router.replace('/'); }, [busy]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  }, [back]);
  if (!offer) return null;
  const sizes = offer.sizes, symbol = icons[offer.kind === 'photo' ? 'photo' : offer.kind === 'sound' ? 'sound' : 'clip'];
  const go = () => { if (!busy) choose(at).then(() => router.push('/broadcast'), cannot); };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 16, paddingHorizontal: 16 }}>
      <Back onPress={back} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24 }}>
        {offer.kind === 'photo' ? (
          <View style={{ width: width - 32, height: Math.min(width - 32, height * 0.4), borderRadius: 18, overflow: 'hidden', backgroundColor: c.card }}>
            <Image source={{ uri: offer.preview }} style={{ flex: 1 }} resizeMode="contain" accessibilityLabel="The photo" />
            <View style={{ position: 'absolute', right: 14, bottom: 14, width: LOUPE, height: LOUPE, borderRadius: LOUPE / 2, borderWidth: 3, borderColor: '#fff', overflow: 'hidden', backgroundColor: c.card }}
              accessibilityLabel="A detail, as it will arrive">
              <Image source={{ uri: offer.zooms[at] }} style={{ flex: 1 }} resizeMode="cover" />
              <View style={{ position: 'absolute', left: 14, top: 14 }}><SymbolView name={icons.zoom} size={16} tintColor="#fff" /></View>
            </View>
          </View>
        ) : (
          <SamplePreview kind={offer.kind} level={offer.levels[at]} wave={offer.items[at].header.wave} poster={offer.posters[at]} image={seen.image} playing={playing} muted={muted}
            onPlay={() => setPlaying(!playing)} onMute={() => setMuted(!muted)} width={width - 32} height={Math.min(width - 32, height * 0.4)} />
        )}
        <View style={{ flexDirection: 'row', gap: 20 }} accessibilityRole="radiogroup">
          {sizes.map((_, i) => {
            const on = i === at, fg = on ? c.onAccent : c.dim;
            return (
              <Pressable key={i} onPress={() => !busy && setAt(i)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                accessibilityLabel={kb(sizes[i])}
                style={{ width: 96, paddingVertical: 14, borderRadius: 24, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: on ? c.accent : c.card }}>
                <View style={{ height: iconSize(2), justifyContent: 'center' }}><SymbolView name={symbol} size={iconSize(offer.levels[i])} tintColor={fg} /></View>
                <Dots icon="bolt" lit={3 - offer.levels[i]} color={fg} faded={on ? c.onAccent + '59' : c.dim + '40'} />
                <Dots icon="sharp" lit={offer.levels[i] + 1} color={fg} faded={on ? c.onAccent + '59' : c.dim + '40'} />
              </Pressable>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessible accessibilityLabel={kb(sizes[at])}>
          <SymbolView name={symbol} size={20} tintColor={c.dim} />
          <Text style={{ color: c.dim, fontFamily: rounded, fontWeight: '600', fontSize: 18 }}>{kb(sizes[at])}</Text>
        </View>
      </View>
      <View style={{ alignItems: 'center' }}>
        {busy ? <View style={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="large" color={c.accent} /></View> : <RoundButton icon="broadcast" title="Broadcast" onPress={go} />}
      </View>
    </View>
  );
}
