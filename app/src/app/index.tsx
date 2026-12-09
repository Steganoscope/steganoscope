// The camera: it feeds every QR code it sees to the engine and shows what arrives. Broadcast picks a
// file and broadcasts it.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Mark } from '../components/Mark.tsx';
import { Received } from '../components/Received.tsx';
import { Button, Caption, Card, Label, RoundButton, kb, useColors } from '../components/ui.tsx';
import { statsEnabled } from '../lib/config.ts';
import { engine } from '../lib/engine.ts';
import { send } from '../lib/outbox.ts';
import { Reception, type Shown } from '../lib/receive.ts';
import { SHOWABLE } from '../lib/shared.ts';
import { Stats } from '../lib/stats.ts';

async function sendFile(uri: string, name: string, mime: string) {
  try {
    const file = new File(uri);
    if ((file.size ?? 0) > engine.maxLen) throw new Error(`${name} is ${kb(file.size!)}; up to ${kb(engine.maxLen)} can be broadcast.`);
    send({ name, mime, bytes: await file.bytes() });
  } catch (e) {
    Alert.alert('Cannot broadcast this', (e as Error).message);
  }
}

async function pickPhoto() {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 1 });
  if (r.canceled) return;
  const a = r.assets[0];
  await sendFile(a.uri, a.fileName ?? 'photo.jpg', a.mimeType ?? 'image/jpeg');
}

async function pickFile() {
  const r = await File.pickFileAsync({ mimeTypes: SHOWABLE });
  if (!r.canceled) await sendFile(r.result.uri, r.result.name, r.result.type || 'application/octet-stream');
}

const choose = () => Alert.alert('Broadcast', undefined, [
  { text: 'Photo or video', onPress: pickPhoto },
  { text: 'File', onPress: pickFile },
  { text: 'Cancel', style: 'cancel' },
]);

export default function Camera() {
  const c = useColors(), focused = useIsFocused(), inset = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [reception] = useState(() => new Reception(engine.receiver()));
  const [shown, setShown] = useState<Shown>(reception.shown);
  const stats = useRef(new Stats());
  const [, redraw] = useState(0);
  useEffect(() => { reception.changed = setShown; }, [reception]);

  const onCode = useCallback(({ data }: { data: string }) => {
    const r = reception.scan(data);
    if (!statsEnabled) return;
    stats.current.scan(Date.now(), r && !r.error ? r : null);
    if (r?.ready) { stats.current.finish(r.id); console.log(stats.current.report()); }
    redraw(x => x + 1);
  }, [reception]);

  const asking = !!permission && !permission.granted;
  return (
    <View style={{ flex: 1, backgroundColor: asking ? c.bg : '#000' }}>
      {focused && !asking && <StatusBar style="light" />}
      {focused && permission?.granted && (
        <CameraView style={StyleSheet.absoluteFill} facing="back" autofocus="on"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onCode} />
      )}
      {!asking && <>
        <View style={[styles.shade, styles.shadeTop]} pointerEvents="none" />
        <View style={[styles.shade, styles.shadeBottom]} pointerEvents="none" />
      </>}
      <View style={{ flex: 1, alignItems: 'center', gap: 16, padding: 16, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 16 }}>
        {asking ? (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 24 }}>
            <Mark width={260} />
            <Label>Point your camera at a QR stream to receive it.</Label>
            <Button kind="primary" icon="camera" title="Allow camera" onPress={requestPermission} />
          </View>
        ) : (
          <>
            <Mark width={130} onDark />
            <View style={{ flex: 1 }} />
            {shown.kind === 'waiting' && <Caption color="#FFFFFF">Point at a QR stream</Caption>}
          </>
        )}
        <View style={{ alignSelf: 'stretch', gap: 12 }}>
          {shown.kind === 'error' && <Card><Label>Cannot open this: {shown.message}.</Label></Card>}
          {shown.kind === 'progress' && (
            <Card>
              <Label bold>{kb(shown.progress.len)} · {Math.floor((100 * shown.progress.rank) / shown.progress.n)}%</Label>
              <Label dim size={14}>{shown.progress.rank} of {shown.progress.n} blocks</Label>
            </Card>
          )}
          {shown.kind === 'received' && <Received file={shown.file} onDismiss={() => reception.dismiss()} />}
          {statsEnabled && <Card><Label dim size={13}>{stats.current.live(Date.now()) ?? stats.current.report() ?? 'stats on: waiting for codes'}</Label></Card>}
        </View>
        <RoundButton icon="broadcast" title="Broadcast" color={asking ? c.fg : '#FFFFFF'} onPress={choose} />
      </View>
    </View>
  );
}

// Darkening at the top and bottom of the camera, behind the mark and the words.
const styles = StyleSheet.create({
  shade: { position: 'absolute', left: 0, right: 0 },
  shadeTop: { top: 0, height: 180, experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0))' },
  shadeBottom: { bottom: 0, height: 280, experimental_backgroundImage: 'linear-gradient(to top, rgba(0, 0, 0, 0.65), rgba(0, 0, 0, 0))' },
});
