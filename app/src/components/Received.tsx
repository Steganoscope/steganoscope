// What arrived, for as long as it is on screen: a picture or text is shown, audio is only named until it
// plays. It only stands in until content is drawn over the camera itself.
import { Canvas, Image, Skia } from '@shopify/react-native-skia';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { Content } from '../lib/engine.ts';
import { Button, Card, Label, kb } from './ui.tsx';

export function Received({ file, onDismiss }: { file: Content; onDismiss: () => void }) {
  const [width, setWidth] = useState(0);
  const picture = useMemo(() => (file.mime.startsWith('image/') ? Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(file.bytes)) : null), [file]);
  const text = useMemo(() => (file.mime.startsWith('text/') ? new TextDecoder().decode(file.bytes.subarray(0, 4000)) : null), [file]);
  return (
    <Card>
      <Label bold>Received {file.name}</Label>
      <Label dim size={14}>{file.mime} · {kb(file.bytes.length)} · not saved</Label>
      {picture && (
        <View onLayout={e => setWidth(e.nativeEvent.layout.width)}>
          <Canvas style={{ width, height: 240 }} accessibilityLabel={`The received picture, ${file.name}`}>
            <Image image={picture} x={0} y={0} width={width} height={240} fit="contain" />
          </Canvas>
        </View>
      )}
      {text !== null && <ScrollView style={{ maxHeight: 160 }}><Label>{text}</Label></ScrollView>}
      <Button icon="close" title="Dismiss" onPress={onDismiss} />
    </Card>
  );
}
