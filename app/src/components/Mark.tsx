// The Steganoscope mark, drawn from the same SVG as the icons (tools/brand.mjs).
import { Canvas, Group, ImageSVG, Skia } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { MARK, MARK_DARK } from '../lib/mark.ts';

// `onDark` fixes the colouring whatever the theme: true for use over the camera, false for on white.
export function Mark({ width, onDark }: { width: number; onDark?: boolean }) {
  const scheme = useColorScheme(), dark = onDark ?? scheme === 'dark';
  const svg = useMemo(() => Skia.SVG.MakeFromString(dark ? MARK_DARK : MARK), [dark]);
  const height = (width * 84) / 216;
  return (
    <Canvas style={{ width, height }} accessibilityLabel="Steganoscope">
      {/* The SVG has its own size (864 wide, for the icons), which ImageSVG keeps whatever size it
          is given, so scale it. */}
      {svg && <Group transform={[{ scale: width / 864 }]}><ImageSVG svg={svg} /></Group>}
    </Canvas>
  );
}
