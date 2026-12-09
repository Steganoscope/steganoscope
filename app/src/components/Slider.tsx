// A slider over a few steps. Built on React Native's own touch handling; the whole strip answers to
// touch, and screen readers can step it.
import { useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { useColors } from './ui.tsx';

const THICK = 44, KNOB = 28, TRACK = 6;

type Props = {
  steps: number; value: number; label: string; valueText: string;
  onChange: (step: number) => void; onDone?: (step: number) => void;
};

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

  const along = (steps > 1 ? value / (steps - 1) : 1) * Math.max(0, length - KNOB);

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
        <View style={[styles.track, { width: along + KNOB / 2, backgroundColor: c.accent }]} />
        <View style={[styles.knob, { left: along, backgroundColor: c.accent }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { position: 'absolute', left: 0, top: (THICK - TRACK) / 2, height: TRACK, borderRadius: TRACK / 2 },
  knob: { position: 'absolute', top: (THICK - KNOB) / 2, width: KNOB, height: KNOB, borderRadius: KNOB / 2, borderWidth: 3, borderColor: '#fff' },
});
