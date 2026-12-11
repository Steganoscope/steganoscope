// What a reading phone just said, as a picture that fades in and out (lib/says.ts): the same for the sender, over its code, and for the reader,
// over what it reads, on a dark plate. Plain shapes, no words, like the hint of the camera screen. It catches no touch.
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import { commandOf, type Art } from '../lib/says.ts';
import type { Say } from './useFeedback.ts';
import { icons, type Icon } from './ui.tsx';

const AMBER = '#F5A524', SIZE = 44;

// The shapes of each picture, in order: an icon and whether it is the amber arrow.
const SHAPES: Record<Art, { icon: Icon; arrow?: boolean }[]> = {
  slower: [{ icon: 'gauge' }, { icon: 'down', arrow: true }],
  lessDense: [{ icon: 'gridMany' }, { icon: 'right', arrow: true }, { icon: 'gridFew' }],
  faster: [{ icon: 'gauge' }, { icon: 'up', arrow: true }],
  missed: [{ icon: 'hole' }, { icon: 'down', arrow: true }],
  began: [{ icon: 'begin' }],
  done: [{ icon: 'done' }],
};

// `plate`: a dark plate behind it, for over a picture; `ink` is the colour of the shapes that are not the arrow.
export function Said({ say, plate, ink }: { say: Say | null; plate: boolean; ink: string }) {
  const shown = say ? commandOf(say.kind) : null;
  const opacity = useSharedValue(0);
  useEffect(() => {
    if (!shown) return;
    opacity.value = withSequence(withTiming(1, { duration: 200 }), withDelay(1300, withTiming(0, { duration: 1000 })));
  }, [say?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value * (shown?.grey ? 0.55 : 1) }));
  if (!shown) return null;
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={fade}>
      <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6 }, plate && { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 18, paddingVertical: 12, paddingHorizontal: 16 }]}>
        {SHAPES[shown.art].map((s, i) => <SymbolView key={i} name={icons[s.icon]} size={SIZE} tintColor={s.arrow ? AMBER : ink} />)}
      </View>
    </Animated.View>
  );
}
