// One QR code, drawn from the module pixels the native code makes: black on white, the quiet zone
// included, and every module a whole number of screen pixels.
import { AlphaType, Canvas, ColorType, FilterMode, Image, MipmapMode, Skia } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { PixelRatio } from 'react-native';

export function QrCode({ pixels, size }: { pixels: Uint8Array; size: number }) {
  const side = Math.sqrt(pixels.length);
  const image = useMemo(
    () => Skia.Image.MakeImage({ width: side, height: side, colorType: ColorType.Gray_8, alphaType: AlphaType.Opaque }, Skia.Data.fromBytes(pixels), side),
    [pixels, side],
  );
  const ratio = PixelRatio.get(), drawn = (Math.floor((size * ratio) / side) * side) / ratio;
  return (
    <Canvas style={{ width: drawn, height: drawn }} accessibilityLabel="QR code being broadcast">
      <Image image={image} x={0} y={0} width={drawn} height={drawn} fit="fill" sampling={{ filter: FilterMode.Nearest, mipmap: MipmapMode.None }} />
    </Canvas>
  );
}
