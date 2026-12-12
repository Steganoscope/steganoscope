// The preview of a sound or clip on the screen where its level is chosen (app/choose.tsx): the first seconds at the level chosen, with
// its loudness as bars that are thin and faint at the plainest level and thick and solid at the sharpest, a magnifier on them (and, for a
// clip, on its first picture at the size of the level), a play button and a mute button. Nothing plays until it is asked to.
import { SymbolView } from 'expo-symbols';
import { Image, View } from 'react-native';
import { Canvas, Image as SkiaImage, type SkImage } from '@shopify/react-native-skia';
import { MuteButton, PauseButton } from './Controls.tsx';
import { icons } from './ui.tsx';

const OPACITY = [0.45, 0.7, 1], THICK = [0.28, 0.5, 0.72];

// Bars from `wave` (each 0 to 255) from index `from` up to `to`, drawn in `width` by `height`, for the level (0 plainest to 2 sharpest).
function WaveBars({ wave, level, width, height, from = 0, to = wave.length }: { wave: Uint8Array; level: number; width: number; height: number; from?: number; to?: number }) {
  const values = wave.length ? Array.from(wave.subarray(from, Math.max(from + 1, to))) : new Array(24).fill(0);
  const step = width / values.length, thick = step * THICK[level];
  return (
    <View style={{ width, height, flexDirection: 'row', alignItems: 'center' }}>
      {values.map((v, i) => (
        <View key={i} style={{ position: 'absolute', left: i * step + (step - thick) / 2, width: thick, height: Math.max(4, (v / 255) * height), borderRadius: Math.min(3, thick / 2), backgroundColor: '#fff', opacity: OPACITY[level] }} />
      ))}
    </View>
  );
}

const LOUPE = 120;

export function SamplePreview({ kind, level, wave, poster, image, playing, muted, onPlay, onMute, width, height }: {
  kind: 'sound' | 'video'; level: number; wave: Uint8Array; poster?: string; image: SkImage | null; playing: boolean; muted: boolean;
  onPlay: () => void; onMute: () => void; width: number; height: number;
}) {
  const isClip = kind === 'video';
  const stripHeight = isClip ? 48 : 0, pictureHeight = height - stripHeight - 12;
  return (
    <View style={{ width, height, borderRadius: 18, overflow: 'hidden', backgroundColor: '#1B242B' }}>
      {isClip ? (
        <>
          <View style={{ width, height: pictureHeight, backgroundColor: '#000' }}>
            {playing && image
              ? <Canvas style={{ width, height: pictureHeight }}><SkiaImage image={image} x={0} y={0} width={width} height={pictureHeight} fit="contain" /></Canvas>
              : poster ? <Image source={{ uri: poster }} style={{ width, height: pictureHeight }} resizeMode="contain" accessibilityLabel="The first picture of the clip" /> : null}
          </View>
          <View style={{ position: 'absolute', left: 16, right: 16, bottom: 6 }}><WaveBars wave={wave} level={level} width={width - 32} height={stripHeight} /></View>
          {poster && (
            <View style={{ position: 'absolute', right: 14, bottom: stripHeight + 22, width: LOUPE, height: LOUPE, borderRadius: LOUPE / 2, borderWidth: 3, borderColor: '#fff', overflow: 'hidden', backgroundColor: '#1B242B' }}
              accessibilityLabel="A detail, as it will arrive">
              <Image source={{ uri: poster }} style={{ position: 'absolute', width: LOUPE * 3, height: LOUPE * 3, left: -LOUPE, top: -LOUPE }} resizeMode="cover" />
              <View style={{ position: 'absolute', left: 10, top: 10 }}><SymbolView name={icons.zoom} size={14} tintColor="#fff" /></View>
            </View>
          )}
        </>
      ) : (
        <>
          <View style={{ position: 'absolute', left: 16, top: 24 }}><WaveBars wave={wave} level={level} width={width - 32} height={Math.max(60, height - 150)} /></View>
          <View style={{ position: 'absolute', right: 14, bottom: 14, width: LOUPE, height: LOUPE, borderRadius: LOUPE / 2, borderWidth: 3, borderColor: '#fff', overflow: 'hidden', backgroundColor: '#0F171C', alignItems: 'center', justifyContent: 'center' }}
            accessibilityLabel="A detail, as it will arrive">
            <WaveBars wave={wave} level={level} width={LOUPE - 24} height={LOUPE * 0.6} from={Math.max(0, Math.floor(wave.length / 2) - 4)} to={Math.floor(wave.length / 2) + 3} />
          </View>
        </>
      )}
      <View style={{ position: 'absolute', left: 16, top: isClip ? 14 : undefined, bottom: isClip ? undefined : 18 }} pointerEvents="box-none"><PauseButton paused={!playing} onPress={onPlay} /></View>
      <View style={{ position: 'absolute', right: 14, top: 14 }}><MuteButton muted={muted} onPress={onMute} /></View>
    </View>
  );
}
