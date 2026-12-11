// A slider over a few steps. Built on React Native's own touch handling; the whole strip answers to
// touch, and screen readers can step it.
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { useEffect, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import { useColors } from './ui.tsx';

const AMBER = '#F5A524', THICK = 44, KNOB = 28, TRACK = 6;

type Props = {
  steps: number; value: number; label: string; valueText: string;
  onChange: (step: number) => void; onDone?: (step: number) => void;
  // Steps that are marked, in amber on the track and round the knob (what a camera is not seen to read).
  zone?: boolean[];
  // The time the knob was last moved by itself, by what a reading phone said (0 or none if never): the knob then slides, and a ghost
  // shows over it for a moment, as if it had taken the slider.
  ghost?: number;
};

// The ghost, 8 by 8 cells: a rounded body, two eyes, a ragged hem.
const GHOST = 24;
const ghostBody = Skia.Path.Make(), ghostEyes = Skia.Path.Make();
['..XXXX..', '.XXXXXX.', 'XXXXXXXX', 'XXXXXXXX', 'XXXXXXXX', 'XXXXXXXX', 'XXXXXXXX', 'XX.XX.XX'].forEach((row, y) => {
  [...row].forEach((ch, x) => { if (ch === 'X') ghostBody.addRect({ x, y, width: 1.02, height: 1.02 }); });
});
[[2, 3], [5, 3]].forEach(([x, y]) => ghostEyes.addRect({ x, y, width: 1, height: 2 }));

export function Slider(props: Props) {
  const c = useColors();
  const { steps, value, label, valueText } = props;
  const [length, setLength] = useState(0);
  const latest = useRef({ ...props, length, from: 0, step: value });
  Object.assign(latest.current, props, { length });

  const [responder] = useState(() => {
    // The step under a point `at` along the strip, measured from its left end.
    const move = (at: number) => {
      const s = latest.current;
      const share = Math.max(0, Math.min(1, (at - KNOB / 2) / (s.length - KNOB)));
      s.step = Math.round(share * (s.steps - 1));
      s.onChange(s.step);
    };
    const done = () => latest.current.onDone?.(latest.current.step);
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: e => {
        latest.current.from = e.nativeEvent.locationX;
        move(latest.current.from);
      },
      onPanResponderMove: (_, g) => move(latest.current.from + g.dx),
      onPanResponderRelease: done,
      onPanResponderTerminate: done,
    });
  });

  const centre = (k: number) => KNOB / 2 + (steps > 1 ? k / (steps - 1) : 0) * Math.max(0, length - KNOB);
  // Each marked step is amber from halfway to the step before to halfway to the step after; at an end, to the end.
  const marks = (props.zone ?? []).map((on, k) => !on ? null : { from: k === 0 ? 0 : (centre(k - 1) + centre(k)) / 2, to: k === steps - 1 ? length : (centre(k) + centre(k + 1)) / 2 });
  const along = (steps > 1 ? value / (steps - 1) : 1) * Math.max(0, length - KNOB);
  // The knob's place is drawn from a value that slides when the change came from a reading phone, and jumps when it came from a finger.
  const place = useSharedValue(along), shown = useSharedValue(0);
  const slid = useRef(0);
  useEffect(() => {
    const byItself = !!props.ghost && props.ghost !== slid.current;
    slid.current = props.ghost ?? 0;
    place.value = byItself ? withTiming(along, { duration: 400 }) : along;
  }, [along, props.ghost]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (props.ghost) shown.value = withSequence(withTiming(1, { duration: 150 }), withDelay(900, withTiming(0, { duration: 500 })));
  }, [props.ghost]); // eslint-disable-line react-hooks/exhaustive-deps
  const fill = useAnimatedStyle(() => ({ width: place.value + KNOB / 2 }));
  const knob = useAnimatedStyle(() => ({ left: place.value }));
  const ghost = useAnimatedStyle(() => ({ left: place.value + (KNOB - GHOST) / 2, opacity: shown.value }));
  return (
    <View {...responder.panHandlers} onLayout={e => setLength(e.nativeEvent.layout.width)} style={{ height: THICK, flex: 1 }}
      accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: valueText }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => {
        const next = Math.max(0, Math.min(steps - 1, value + (e.nativeEvent.actionName === 'increment' ? 1 : -1)));
        props.onChange(next);
        props.onDone?.(next);
      }}>
      {/* Touches pass through what is drawn, so that they are measured from the strip itself. */}
      <View pointerEvents="none" style={{ flex: 1 }}>
        <View style={[styles.track, { right: 0, backgroundColor: '#D5DEE4' }]} />
        <Animated.View style={[styles.track, { backgroundColor: c.accent }, fill]} />
        {marks.map((m, k) => m && <View key={k} style={[styles.track, { left: m.from, width: m.to - m.from, backgroundColor: AMBER }]} />)}
        <Animated.View style={[styles.knob, { backgroundColor: c.accent }, props.zone?.[value] && { borderColor: AMBER }, knob]} />
        <Animated.View style={[{ position: 'absolute', top: -GHOST + 6, width: GHOST, height: GHOST }, ghost]}>
          <Canvas style={{ width: GHOST, height: GHOST }}>
            <Path path={ghostBody} color="#8A97A1" transform={[{ scale: GHOST / 8 }]} />
            <Path path={ghostEyes} color="#FFFFFF" transform={[{ scale: GHOST / 8 }]} />
          </Canvas>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { position: 'absolute', left: 0, top: (THICK - TRACK) / 2, height: TRACK, borderRadius: TRACK / 2 },
  knob: { position: 'absolute', top: (THICK - KNOB) / 2, width: KNOB, height: KNOB, borderRadius: KNOB / 2, borderWidth: 3, borderColor: '#fff' },
});
