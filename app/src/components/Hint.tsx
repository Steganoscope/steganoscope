// A hint on the camera, in pictures: a viewfinder that pulses ("point at a QR stream"), or, when a code
// has left the view, chevrons at the screen edge it left by, lighting up outwards. It fades in and out and
// keeps its last picture while it fades.
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import { icons } from './ui.tsx';

export type Hinting = { kind: 'stream' | 'back'; way: number | null } | null;

const WHITE = '#FFFFFF', CHEVRONS = 3, STEP = 28, SIZE = 44, MARGIN = 56;

function Chevron({ i, beat, angle, x, y }: { i: number; beat: SharedValue<number>; angle: number; x: number; y: number }) {
  const style = useAnimatedStyle(() => ({ opacity: interpolate((beat.value - i / CHEVRONS + 1) % 1, [0, 0.5, 1], [1, 0.25, 0.25]) }));
  return (
    <Animated.View style={[styles.at, { left: x - SIZE / 2, top: y - SIZE / 2, width: SIZE, height: SIZE, transform: [{ rotate: `${angle}rad` }] }, style]}>
      <SymbolView name={icons.chevron} size={SIZE} tintColor={WHITE} />
    </Animated.View>
  );
}

export function Hint({ hint }: { hint: Hinting }) {
  const { width, height } = useWindowDimensions();
  const last = useRef<NonNullable<Hinting> | null>(null);
  if (hint) last.current = hint;
  const shown = last.current;
  const fade = useAnimatedStyle(() => ({ opacity: withTiming(hint ? 1 : 0, { duration: 300 }) }), [hint]);
  const beat = useSharedValue(0), pulse = useSharedValue(1);
  useEffect(() => {
    beat.value = withRepeat(withTiming(1, { duration: 1000, easing: Easing.linear }), -1);
    pulse.value = withRepeat(withSequence(withTiming(0.5, { duration: 900 }), withTiming(1, { duration: 900 })), -1);
  }, [beat, pulse]);
  const throb = useAnimatedStyle(() => ({ opacity: pulse.value }));

  if (!shown) return null;
  let chevrons: React.ReactNode = null;
  if (shown.kind === 'back' && shown.way !== null) {
    const ux = Math.cos(shown.way), uy = Math.sin(shown.way), cx = width / 2, cy = height / 2;
    // From the middle of the screen along the way, as far as the margin allows.
    const reach = Math.min(ux > 0 ? (width - MARGIN - cx) / ux : ux < 0 ? (MARGIN - cx) / ux : Infinity, uy > 0 ? (height - MARGIN - cy) / uy : uy < 0 ? (MARGIN - cy) / uy : Infinity);
    chevrons = Array.from({ length: CHEVRONS }, (_, i) => {
      const back = (CHEVRONS - 1 - i) * STEP;
      return <Chevron key={i} i={i} beat={beat} angle={shown.way!} x={cx + ux * (reach - back)} y={cy + uy * (reach - back)} />;
    });
  }
  return (
    <Animated.View style={[StyleSheet.absoluteFill, fade]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {chevrons ?? (
        <Animated.View style={[styles.middle, throb]}>
          <SymbolView name={icons.scan} size={96} tintColor={WHITE} />
        </Animated.View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  at: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
