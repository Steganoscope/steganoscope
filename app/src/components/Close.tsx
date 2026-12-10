// The way out of a screen that has not broadcast anything yet.
import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';
import { Pressable } from 'react-native';
import { icons, useColors } from './ui.tsx';

export function Close() {
  const c = useColors();
  return (
    <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Cancel"
      style={({ pressed }) => ({ alignSelf: 'flex-start', width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.card, opacity: pressed ? 0.7 : 1 })}>
      <SymbolView name={icons.close} size={18} tintColor={c.fg} />
    </Pressable>
  );
}
