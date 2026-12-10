// While the camera view is pinched to zoom: a magnifier and a bar that fills as the zoom grows. No number,
// because the factor depends on the phone and the app cannot read it.
import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { MAX_ZOOM } from '../lib/zoom.ts';
import { icons } from './ui.tsx';

export function ZoomBadge({ zoom, visible, top }: { zoom: number; visible: boolean; top: number }) {
  const fade = useAnimatedStyle(() => ({ opacity: withTiming(visible ? 1 : 0, { duration: 250 }) }), [visible]);
  return (
    <Animated.View pointerEvents="none" style={[styles.badge, { top }, fade]} accessible={false}>
      <SymbolView name={icons.zoom} size={20} tintColor="#FFFFFF" />
      <View style={styles.track}><View style={[styles.fill, { width: `${(100 * zoom) / MAX_ZOOM}%` }]} /></View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, height: 44, borderRadius: 22, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  track: { width: 90, height: 6, borderRadius: 3, backgroundColor: 'rgba(255, 255, 255, 0.3)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },
});
