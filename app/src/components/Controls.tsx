// The round buttons beside Broadcast while something is received: Save, greyed out while a ring
// around it fills, lit as soon as there is something to save and, for a picture that sharpens, with the ring still
// filling until it is whole, and close. Sound has pause and mute too, drawn under it.
import { Canvas, Path } from '@shopify/react-native-skia';
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Easing, useSharedValue, withTiming } from 'react-native-reanimated';
import { icons, useColors } from './ui.tsx';

// A circle drawn clockwise from the top.
const RING = 'M27 2 A25 25 0 1 1 26.99 2';

export function SaveButton({ progress, early = false, onPress }: { progress: number; early?: boolean; onPress: () => void }) {
  const c = useColors(), whole = progress >= 1, ready = whole || early;
  return (
    <Pressable onPress={onPress} disabled={!ready} accessibilityRole="button" accessibilityLabel="Save"
      accessibilityState={{ disabled: !ready }} accessibilityValue={{ text: whole ? 'ready' : `${Math.floor(100 * progress)} per cent arrived${early ? ', can be saved as it is' : ''}` }}
      style={({ pressed }) => [styles.round, { backgroundColor: ready ? c.accent : 'rgba(0, 0, 0, 0.6)', opacity: pressed ? 0.7 : 1 }]}>
      {!whole && (
        <Canvas style={styles.ring} pointerEvents="none">
          <Path path={RING} color="rgba(255, 255, 255, 0.2)" style="stroke" strokeWidth={3} />
          <Path path={RING} color={early ? '#FFFFFF' : c.accent} style="stroke" strokeWidth={3} end={progress} />
        </Canvas>
      )}
      <SymbolView name={icons.save} size={22} tintColor={ready ? c.onAccent : 'rgba(255, 255, 255, 0.35)'} />
    </Pressable>
  );
}

export function CloseButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Close"
      style={({ pressed }) => [styles.round, { backgroundColor: 'rgba(0, 0, 0, 0.6)', opacity: pressed ? 0.7 : 1 }]}>
      <SymbolView name={icons.close} size={20} tintColor="#fff" />
    </Pressable>
  );
}

// Where Close was, for a few seconds after it: brings back what was just closed, and a ring around it drains as the time runs out.
export function UndoButton({ ms, onPress, onExpire }: { ms: number; onPress: () => void; onExpire: () => void }) {
  const left = useSharedValue(1);
  useEffect(() => {
    left.value = 1;
    left.value = withTiming(0, { duration: ms, easing: Easing.linear });
    const timer = setTimeout(onExpire, ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Undo"
      style={({ pressed }) => [styles.round, { backgroundColor: 'rgba(0, 0, 0, 0.6)', opacity: pressed ? 0.7 : 1 }]}>
      <Canvas style={styles.ring} pointerEvents="none">
        <Path path={RING} color="#FFFFFF" style="stroke" strokeWidth={3} end={left} />
      </Canvas>
      <SymbolView name={icons.undo} size={20} tintColor="#fff" />
    </Pressable>
  );
}

export function MuteButton({ muted, onPress }: { muted: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={muted ? 'Unmute' : 'Mute'}
      style={({ pressed }) => [styles.round, { backgroundColor: 'rgba(0, 0, 0, 0.6)', opacity: pressed ? 0.7 : 1 }]}>
      <SymbolView name={icons[muted ? 'muted' : 'sound']} size={22} tintColor="#fff" />
    </Pressable>
  );
}

// Folds a text to its first level, or opens everything again.
export function FoldButton({ folded, onPress }: { folded: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={folded ? 'Open everything' : 'Fold to the first level'}
      style={({ pressed }) => [styles.round, { backgroundColor: 'rgba(0, 0, 0, 0.6)', opacity: pressed ? 0.7 : 1 }]}>
      <SymbolView name={icons[folded ? 'unfold' : 'fold']} size={22} tintColor="#fff" />
    </Pressable>
  );
}

export function PauseButton({ paused, onPress }: { paused: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={paused ? 'Play' : 'Pause'}
      style={({ pressed }) => [styles.round, { backgroundColor: 'rgba(0, 0, 0, 0.6)', opacity: pressed ? 0.7 : 1 }]}>
      <SymbolView name={icons[paused ? 'play' : 'pause']} size={22} tintColor="#fff" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 54, height: 54, left: -3, top: -3 },
});
