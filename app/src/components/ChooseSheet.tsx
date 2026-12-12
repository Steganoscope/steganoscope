// What to broadcast: round buttons fanned out above the Broadcast button over the dimmed camera, icons only (each has its name
// for screen readers), and a close button where the Broadcast button was. Not a system pop-up, so that the system's own
// pickers can open straight from it.
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { BUTTON, CLOSE, fan, type Point } from '../lib/fan.ts';
import { icons, useColors, type Icon } from './ui.tsx';

export type Choice = { title: string; icon: Icon; onPress: () => void };


// `anchor` is the centre of the Broadcast button, which the close button covers.
export function ChooseSheet({ choices, anchor, onClose }: { choices: Choice[]; anchor: Point; onClose: () => void }) {
  const c = useColors(), { width } = useWindowDimensions();
  useEffect(() => { // Android's back button closes the menu, not the app
    const back = BackHandler.addEventListener('hardwareBackPress', () => (onClose(), true));
    return () => back.remove();
  }, [onClose]);
  const spots = fan(choices.length, anchor, width);

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Animated.View entering={FadeIn.duration(200)} style={[StyleSheet.absoluteFill, styles.backdrop]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel" />
      </Animated.View>
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {choices.map(({ title, icon, onPress }, i) => (
          <Animated.View key={title} entering={ZoomIn.duration(200).delay(i * 25)} style={[styles.button, { left: spots[i].x - BUTTON / 2, top: spots[i].y - BUTTON / 2 }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={() => { onClose(); onPress(); }}
              style={({ pressed }) => [styles.fill, { backgroundColor: c.accent, opacity: pressed ? 0.7 : 1 }]}>
              <SymbolView name={icons[icon]} size={28} tintColor={c.onAccent} />
            </Pressable>
          </Animated.View>
        ))}
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onClose}
          style={({ pressed }) => [styles.button, styles.fill, { backgroundColor: c.accent, opacity: pressed ? 0.7 : 1, width: CLOSE, height: CLOSE, borderRadius: CLOSE / 2, left: anchor.x - CLOSE / 2, top: anchor.y - CLOSE / 2 }]}>
          <SymbolView name={icons.close} size={22} tintColor={c.onAccent} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  button: { position: 'absolute', width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2 },
  fill: { width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center' },
});
