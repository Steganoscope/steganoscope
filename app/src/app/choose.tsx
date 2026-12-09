// Between picking a photo and broadcasting it: the photo in up to three sizes, each with about how
// long it takes to arrive, and how that trades off: quicker or sharper. A magnifier shows a detail as the
// chosen size will arrive. The middle size is what every photo was sent as before there was a choice.
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RoundButton, icons, kb, rounded, useColors, type Icon } from '../components/ui.tsx';
import { seconds } from '../lib/levels.ts';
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

const ICONS: Icon[] = ['quick', 'steady', 'thorough']; // by size made, smallest first

export default function Choose() {
  const c = useColors(), inset = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const [offer] = useState(offering);
  const [at, setAt] = useState(offer?.start ?? 0), [busy, setBusy] = useState(false);
  useEffect(() => watchPreparing(setBusy), []);
  const back = useCallback(() => { if (busy) return; discard(); if (router.canGoBack()) router.back(); else router.replace('/'); }, [busy]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  }, [back]);
  if (!offer) return null;
  const sizes = offer.sizes;
  const go = () => { if (!busy) choose(at).then(() => router.replace('/broadcast'), cannot); };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 16, paddingHorizontal: 16 }}>
      <Pressable onPress={back} accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} style={{ width: 44, height: 44, justifyContent: 'center' }}>
        <SymbolView name={icons.back} size={24} tintColor={c.dim} />
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24 }}>
        <View style={{ width: width - 32, height: Math.min(width - 32, height * 0.4), borderRadius: 18, overflow: 'hidden', backgroundColor: c.card }}>
          <Image source={{ uri: offer.preview }} style={{ flex: 1 }} resizeMode="contain" accessibilityLabel="The photo" />
          <View style={{ position: 'absolute', right: 14, bottom: 14, width: LOUPE, height: LOUPE, borderRadius: LOUPE / 2, borderWidth: 3, borderColor: '#fff', overflow: 'hidden', backgroundColor: c.card }}
            accessibilityLabel="A detail, as it will arrive">
            <Image source={{ uri: offer.zooms[at] }} style={{ flex: 1 }} resizeMode="cover" />
            <View style={{ position: 'absolute', left: 14, top: 14 }}><SymbolView name={icons.zoom} size={16} tintColor="#fff" /></View>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 20 }} accessibilityRole="radiogroup">
          {sizes.map((_, i) => {
            const on = i === at, fg = on ? c.onAccent : c.dim;
            return (
              <Pressable key={i} onPress={() => !busy && setAt(i)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                accessibilityLabel={`${kb(sizes[i])}, about ${seconds(sizes[i])} seconds`}
                style={{ width: 96, paddingVertical: 14, borderRadius: 24, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: on ? c.accent : c.card }}>
                <SymbolView name={icons[ICONS[offer.levels[i]]]} size={30} tintColor={fg} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <SymbolView name={icons.clock} size={14} tintColor={fg} />
                  <Text style={{ color: fg, fontFamily: rounded, fontWeight: '700', fontSize: 17 }}>{seconds(sizes[i])} s</Text>
                </View>
                <Dots icon="bolt" lit={3 - offer.levels[i]} color={fg} faded={on ? c.onAccent + '59' : c.dim + '40'} />
                <Dots icon="sharp" lit={offer.levels[i] + 1} color={fg} faded={on ? c.onAccent + '59' : c.dim + '40'} />
              </Pressable>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessible accessibilityLabel={kb(sizes[at])}>
          <SymbolView name={icons.photo} size={20} tintColor={c.dim} />
          <Text style={{ color: c.dim, fontFamily: rounded, fontWeight: '600', fontSize: 18 }}>{kb(sizes[at])}</Text>
        </View>
      </View>
      <View style={{ alignItems: 'center' }}>
        {busy ? <View style={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="large" color={c.accent} /></View> : <RoundButton icon="broadcast" title="Broadcast" onPress={go} />}
      </View>
    </View>
  );
}
