// The camera: it feeds every QR code it sees to the engine and shows what arrives. Send picks a
// file and broadcasts it.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Mark } from '../components/Mark.tsx';
import { Received } from '../components/Received.tsx';
import { Button, Card, Label, kb, useColors } from '../components/ui.tsx';
import { statsEnabled } from '../lib/config.ts';
import { engine } from '../lib/engine.ts';
import { send } from '../lib/outbox.ts';
import { Reception, type Shown } from '../lib/receive.ts';
import { Stats } from '../lib/stats.ts';

async function sendFile(uri: string, name: string, mime: string) {
  try {
    const file = new File(uri);
    if ((file.size ?? 0) > engine.maxLen) throw new Error(`${name} is ${kb(file.size!)}; up to ${kb(engine.maxLen)} can be sent.`);
    send({ name, mime, bytes: await file.bytes() });
  } catch (e) {
    Alert.alert('Cannot send this', (e as Error).message);
  }
}

async function pickPhoto() {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 1 });
  if (r.canceled) return;
  const a = r.assets[0];
  await sendFile(a.uri, a.fileName ?? 'photo.jpg', a.mimeType ?? 'image/jpeg');
}

async function pickFile() {
  const r = await File.pickFileAsync();
  if (!r.canceled) await sendFile(r.result.uri, r.result.name, r.result.type || 'application/octet-stream');
}

const choose = () => Alert.alert('Send', undefined, [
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

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: inset.top + 8, paddingBottom: 8, alignItems: 'center' }}>
        <Mark width={120} />
      </View>
      <View style={{ flex: 1 }}>
        {focused && permission?.granted && (
          <CameraView style={{ flex: 1 }} facing="back" autofocus="on"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onCode} />
        )}
        {permission && !permission.granted && (
          <View style={{ flex: 1, justifyContent: 'center', gap: 12, padding: 16 }}>
            <Label>Steganoscope receives by filming QR codes on another screen. It needs the camera for that.</Label>
            <Button title="Allow camera" onPress={requestPermission} />
          </View>
        )}
      </View>
      <View style={{ padding: 16, paddingBottom: inset.bottom + 16, gap: 12 }}>
        {shown.kind === 'waiting' && <Label dim>Point the camera at a Steganoscope broadcast.</Label>}
        {shown.kind === 'error' && <Label>Cannot open this: {shown.message}.</Label>}
        {shown.kind === 'progress' && (
          <Card>
            <Label bold>{kb(shown.progress.len)} · {Math.floor((100 * shown.progress.rank) / shown.progress.n)}%</Label>
            <Label dim size={14}>{shown.progress.rank} of {shown.progress.n} blocks</Label>
          </Card>
        )}
        {shown.kind === 'received' && <Received file={shown.file} onDismiss={() => reception.dismiss()} />}
        {statsEnabled && <Label dim size={13}>{stats.current.live(Date.now()) ?? stats.current.report() ?? 'stats on: waiting for codes'}</Label>}
        <Button kind="primary" title="Send" onPress={choose} />
      </View>
    </View>
  );
}
