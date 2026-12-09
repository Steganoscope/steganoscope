// What to broadcast: a panel over the camera with one row for each way of getting it. Not a system
// pop-up, so that the system's own pickers can open straight from it.
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Caption, icons, useColors, type Icon } from './ui.tsx';

export type Choice = { title: string; icon: Icon; onPress: () => void };

export function ChooseSheet({ choices, onClose }: { choices: Choice[]; onClose: () => void }) {
  const c = useColors(), inset = useSafeAreaInsets();
  useEffect(() => { // Android's back button closes the panel, not the app
    const back = BackHandler.addEventListener('hardwareBackPress', () => (onClose(), true));
    return () => back.remove();
  }, [onClose]);

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Animated.View entering={FadeIn.duration(200)} style={[StyleSheet.absoluteFill, styles.backdrop]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel" />
      </Animated.View>
      <Animated.View entering={SlideInDown.duration(250)} style={[styles.panel, { backgroundColor: c.bg, paddingBottom: inset.bottom + 12 }]}>
        <View style={[styles.grip, { backgroundColor: c.dim }]} />
        {choices.map(({ title, icon, onPress }) => (
          <Pressable key={title} accessibilityRole="button" onPress={() => { onClose(); onPress(); }}
            style={({ pressed }) => [styles.row, { backgroundColor: c.card, opacity: pressed ? 0.7 : 1 }]}>
            <View style={[styles.badge, { backgroundColor: c.accent }]}>
              <SymbolView name={icons[icon]} size={20} tintColor={c.onAccent} />
            </View>
            <Caption color={c.fg}>{title}</Caption>
          </Pressable>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  grip: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, opacity: 0.4, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 10, borderRadius: 18 },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
