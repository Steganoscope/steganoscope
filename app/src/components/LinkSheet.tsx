// What a tap on a link in a received text shows: where it goes, in full, and an open button. Nothing is opened until the
// button is pressed, and then by the system's own browser, which says for itself if it cannot. The address can be selected
// (held, then copied) since a text field's own menu does that.
import { useEffect } from 'react';
import { BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { parseLink } from '../lib/links.ts';
import { useColors } from './ui.tsx';

const WARNING = '#F5A524';

export function LinkSheet({ href, onClose }: { href: string; onClose: () => void }) {
  const c = useColors(), link = parseLink(href);
  useEffect(() => { // Android's back button closes the sheet, not the app
    const back = BackHandler.addEventListener('hardwareBackPress', () => (onClose(), true));
    return () => back.remove();
  }, [onClose]);
  if (!link) return null;
  const rest = href.slice(href.indexOf(link.host) + link.host.length);
  const open = () => { Linking.openURL(href).catch(() => {}); onClose(); };
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Animated.View entering={FadeIn.duration(150)} style={[StyleSheet.absoluteFill, styles.backdrop]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel" />
      </Animated.View>
      <Animated.View entering={SlideInDown.duration(200)} style={[styles.sheet, { backgroundColor: c.card }]}>
        <Text style={{ color: c.dim, fontSize: 15 }}>Opens in your browser</Text>
        <Text selectable style={[styles.host, { color: c.fg }]}>{link.scheme}://{link.host}</Text>
        {!!rest && rest !== '/' && <Text selectable style={[styles.rest, { color: c.fg }]} numberOfLines={6}>{rest}</Text>}
        {link.unusual && (
          <Text style={{ color: WARNING, fontSize: 15 }}>
            ⚠ Unusual address: it uses letters from another alphabet, and can look like a site you know.
          </Text>
        )}
        <View style={styles.buttons}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel"
            style={({ pressed }) => [styles.button, { borderColor: c.dim, borderWidth: 1, opacity: pressed ? 0.7 : 1 }]}>
            <Text style={{ color: c.fg, fontSize: 17 }}>Cancel</Text>
          </Pressable>
          <Pressable onPress={open} accessibilityRole="button" accessibilityLabel="Open"
            style={({ pressed }) => [styles.button, { backgroundColor: c.accent, opacity: pressed ? 0.7 : 1 }]}>
            <Text style={{ color: c.onAccent, fontSize: 17, fontWeight: '700' }}>Open</Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 24, paddingBottom: 40, gap: 10, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  host: { fontFamily: 'Menlo', fontSize: 20, fontWeight: '700' },
  rest: { fontFamily: 'Menlo', fontSize: 15 },
  buttons: { flexDirection: 'row', gap: 12, marginTop: 10 },
  button: { flex: 1, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
});
