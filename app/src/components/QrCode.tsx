// One QR code, drawn from the module pixels the native code makes: black on white, the quiet zone
// included, and every module a whole number of screen pixels. The mark sits in the middle, on a white
// clearing shaped like the eye: what is under it is lost, which error correction rebuilds.
import { AlphaType, Canvas, ColorType, FilterMode, Group, Image, MipmapMode, Path, Skia } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { PixelRatio, View } from 'react-native';
import { Mark } from './Mark.tsx';

// The eye's outline in the mark's coordinates (tools/brand.mjs): along the top of the winged lid, then
// back under the iris.
const EYE = 'M16 68 C 52 30, 140 20, 192 34 L 222 20 L 198 43 C 170 80, 70 100, 16 68 Z';

export function QrCode({ pixels, size }: { pixels: Uint8Array; size: number }) {
  const side = Math.sqrt(pixels.length);
  const image = useMemo(
    () => Skia.Image.MakeImage({ width: side, height: side, colorType: ColorType.Gray_8, alphaType: AlphaType.Opaque }, Skia.Data.fromBytes(pixels), side),
    [pixels, side],
  );
  const ratio = PixelRatio.get(), drawn = (Math.floor((size * ratio) / side) * side) / ratio;
  // The mark's width, and where its frame (viewBox 10 6 216 84) starts when centred on the code.
  const module = drawn / side, width = (side - 8) * 0.22 * module, scale = width / 216;
  const left = (drawn - width) / 2, top = (drawn - 84 * scale) / 2;
  // The same placing and tilt the mark has, for the clearing drawn into the code's canvas.
  const tilted = [
    { translateX: left }, { translateY: top }, { scale }, { translateX: -10 }, { translateY: -6 },
    { translateX: 115 }, { translateY: 58 }, { rotate: (-4 * Math.PI) / 180 }, { translateX: -115 }, { translateY: -58 },
  ];
  return (
    <View style={{ width: drawn, height: drawn, alignItems: 'center', justifyContent: 'center' }}>
      <Canvas style={{ position: 'absolute', width: drawn, height: drawn }} accessibilityLabel="QR code being broadcast">
        <Image image={image} x={0} y={0} width={drawn} height={drawn} fit="fill" sampling={{ filter: FilterMode.Nearest, mipmap: MipmapMode.None }} />
        <Group transform={tilted}>
          <Path path={EYE} color="#fff" />
          {/* A margin of 1.2 modules around it. */}
          <Path path={EYE} color="#fff" style="stroke" strokeWidth={(2.4 * module) / scale} strokeJoin="round" />
        </Group>
      </Canvas>
      <Mark width={width} onDark={false} />
    </View>
  );
}
