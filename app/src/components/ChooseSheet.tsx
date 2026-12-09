// What to broadcast: round buttons on a circle over the dimmed camera, icons only (each has its name
// for screen readers), a close button in the middle. Not a system pop-up, so that the system's own
// pickers can open straight from it.
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { icons, useColors, type Icon } from './ui.tsx';

export type Choice = { title: string; icon: Icon; onPress: () => void };

const BUTTON = 72, RING = 110, MIDDLE = 52;

export function ChooseSheet({ choices, onClose }: { choices: Choice[]; onClose: () => void }) {
  const c = useColors(), { width, height } = useWindowDimensions();
  useEffect(() => { // Android's back button closes the menu, not the app
    const back = BackHandler.addEventListener('hardwareBackPress', () => (onClose(), true));
    return () => back.remove();
  }, [onClose]);
  const x = width / 2, y = height * 0.55;

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Animated.View entering={FadeIn.duration(200)} style={[StyleSheet.absoluteFill, styles.backdrop]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel" />
      </Animated.View>
      <Animated.View entering={ZoomIn.duration(200)} style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {choices.map(({ title, icon, onPress }, i) => {
          const angle = (i * 2 * Math.PI) / choices.length; // clockwise from the top
          return (
            <Pressable key={title} accessibilityRole="button" accessibilityLabel={title} onPress={() => { onClose(); onPress(); }}
              style={({ pressed }) => [styles.button, { width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, backgroundColor: c.accent, opacity: pressed ? 0.7 : 1,
                left: x + RING * Math.sin(angle) - BUTTON / 2, top: y - RING * Math.cos(angle) - BUTTON / 2 }]}>
              <SymbolView name={icons[icon]} size={28} tintColor={c.onAccent} />
            </Pressable>
          );
        })}
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onClose}
          style={({ pressed }) => [styles.button, { width: MIDDLE, height: MIDDLE, borderRadius: MIDDLE / 2, backgroundColor: c.accent, opacity: pressed ? 0.7 : 1, left: x - MIDDLE / 2, top: y - MIDDLE / 2 }]}>
          <SymbolView name={icons.close} size={20} tintColor={c.onAccent} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  button: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
