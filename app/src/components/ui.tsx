// Small shared pieces of interface.
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, useColorScheme, View, type ViewStyle } from 'react-native';

export function useColors() {
  const dark = useColorScheme() === 'dark';
  // The brand: the fox eye's steel-blue iris for actions, its near-black liner for text.
  // Text on `accent` uses `onAccent`; each pair passes 4.5:1.
  return dark
    ? { bg: '#0A1E2C', fg: '#EEF3F6', dim: '#9AAAB6', card: '#12293A', accent: '#5A91B3', onAccent: '#0A1E2C', danger: '#FF8A80' }
    : { bg: '#F4F7F9', fg: '#14212B', dim: '#55616B', card: '#FFFFFF', accent: '#24557A', onAccent: '#FFFFFF', danger: '#B3261E' };
}

export function Screen({ children, style }: { children?: ReactNode; style?: ViewStyle }) {
  const c = useColors();
  return <View style={[{ flex: 1, backgroundColor: c.bg, padding: 16, gap: 12 }, style]}>{children}</View>;
}

export function Label({ children, dim, size = 16, bold }: { children: ReactNode; dim?: boolean; size?: number; bold?: boolean }) {
  const c = useColors();
  return <Text style={{ color: dim ? c.dim : c.fg, fontSize: size, fontWeight: bold ? '600' : '400' }}>{children}</Text>;
}

// The system's own icons: SF Symbols on iOS, Material Symbols on Android.
export const icons = {
  slow: { ios: 'tortoise.fill', android: 'directions_walk' },
  fast: { ios: 'hare.fill', android: 'directions_run' },
  photo: { ios: 'photo.fill', android: 'image' },
  folder: { ios: 'folder.fill', android: 'folder' },
  mic: { ios: 'mic.fill', android: 'mic' },
  keyboard: { ios: 'keyboard.fill', android: 'keyboard' },
  broadcast: { ios: 'dot.radiowaves.left.and.right', android: 'sensors' },
  stop: { ios: 'stop.fill', android: 'stop' },
  camera: { ios: 'camera.fill', android: 'photo_camera' },
  close: { ios: 'xmark', android: 'close' },
  gear: { ios: 'gearshape.fill', android: 'settings' },
  undo: { ios: 'arrow.counterclockwise', android: 'undo' },
  save: { ios: 'arrow.down.to.line', android: 'download' },
  sound: { ios: 'speaker.wave.2.fill', android: 'volume_up' },
  muted: { ios: 'speaker.slash.fill', android: 'volume_off' },
  pause: { ios: 'pause.fill', android: 'pause' },
  play: { ios: 'play.fill', android: 'play_arrow' },
  scan: { ios: 'qrcode.viewfinder', android: 'qr_code_scanner' },
  chevron: { ios: 'chevron.right', android: 'chevron_right' },
  warning: { ios: 'exclamationmark.triangle.fill', android: 'warning' },
  clock: { ios: 'clock', android: 'schedule' },
  code: { ios: 'qrcode', android: 'qr_code' },
  waveform: { ios: 'waveform', android: 'graphic_eq' },
  video: { ios: 'video.fill', android: 'videocam' },
  clip: { ios: 'play.rectangle.fill', android: 'smart_display' },
  fold: { ios: 'arrow.down.right.and.arrow.up.left', android: 'unfold_less' },
  unfold: { ios: 'arrow.up.left.and.arrow.down.right', android: 'unfold_more' },
  text: { ios: 'text.alignleft', android: 'notes' },
  document: { ios: 'doc.fill', android: 'description' },
  bolt: { ios: 'bolt.fill', android: 'bolt' },
  sharp: { ios: 'sparkles', android: 'auto_awesome' },
  zoom: { ios: 'plus.magnifyingglass', android: 'zoom_in' },
  back: { ios: 'chevron.left', android: 'arrow_back' },
  gauge: { ios: 'speedometer', android: 'speed' },
  down: { ios: 'arrow.down', android: 'arrow_downward' },
  up: { ios: 'arrow.up', android: 'arrow_upward' },
  gridMany: { ios: 'square.grid.3x3.fill', android: 'apps' },
  gridFew: { ios: 'square.grid.2x2.fill', android: 'grid_view' },
  right: { ios: 'arrow.right', android: 'arrow_forward' },
  hole: { ios: 'square.dashed', android: 'check_box_outline_blank' },
  question: { ios: 'questionmark', android: 'question_mark' },
  begin: { ios: 'backward.end.fill', android: 'skip_previous' },
  done: { ios: 'checkmark.circle', android: 'check_circle' },
} satisfies Record<string, SymbolViewProps['name']>;
export type Icon = keyof typeof icons;

export function Button({ title, onPress, icon, kind = 'plain', disabled }: { title: string; onPress: () => void; icon?: Icon; kind?: 'plain' | 'primary' | 'danger'; disabled?: boolean }) {
  const c = useColors();
  const bg = kind === 'primary' ? c.accent : c.card, fg = kind === 'primary' ? c.onAccent : kind === 'danger' ? c.danger : c.fg;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}>
      {icon && <SymbolView name={icons[icon]} size={20} tintColor={fg} />}
      <Text style={{ color: fg, fontSize: 16, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

export const rounded = Platform.select({ ios: 'ui-rounded', default: 'sans-serif-medium' });

// Plain words in the system's rounded face, for what sits directly on a screen. White ones are meant
// for the camera, and carry a shadow so that they stay readable over a bright scene.
export function Caption({ children, color, size = 17 }: { children: ReactNode; color: string; size?: number }) {
  return <Text style={[styles.caption, { color, fontSize: size }, color === '#FFFFFF' && styles.shadow]}>{children}</Text>;
}

// The one action of a screen: a large round icon. Its `title` is for screen readers.
export function RoundButton({ title, icon, onPress, disabled }: { title: string; icon: Icon; onPress: () => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.roundWrap, { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}>
      <View style={[styles.round, { backgroundColor: c.accent }]}>
        <SymbolView name={icons[icon]} size={30} tintColor={c.onAccent} />
      </View>
    </Pressable>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const c = useColors();
  return <View style={[styles.card, { backgroundColor: c.card }]}>{children}</View>;
}

export const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

const styles = StyleSheet.create({
  button: { paddingVertical: 14, paddingHorizontal: 24, borderRadius: 999, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  roundWrap: { alignItems: 'center', gap: 8 },
  round: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  caption: { fontFamily: rounded, fontWeight: '600', letterSpacing: 0.2, textAlign: 'center' },
  shadow: { textShadowColor: 'rgba(0, 0, 0, 0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  card: { padding: 12, borderRadius: 12, gap: 4 },
});
