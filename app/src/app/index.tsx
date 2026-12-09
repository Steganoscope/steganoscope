// The camera: it feeds every QR code it sees to the engine and shows what arrives. Broadcast asks what
// to broadcast.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChooseSheet, type Choice } from '../components/ChooseSheet.tsx';
import { Mark } from '../components/Mark.tsx';
import { Received } from '../components/Received.tsx';
import { Button, Caption, Card, Label, RoundButton, kb, useColors } from '../components/ui.tsx';
import { statsEnabled } from '../lib/config.ts';
import { engine } from '../lib/engine.ts';
import { cannot, sendFile } from '../lib/outbox.ts';
import { Reception, type Shown } from '../lib/receive.ts';
import { FILES } from '../lib/shared.ts';
import { Stats } from '../lib/stats.ts';

// A picture from the library, or one taken now with the system's camera.
async function pickPicture(take: boolean) {
  if (take && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Steganoscope may not use the camera.');
  const open = take ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const r = await open({ mediaTypes: ['images'], quality: 1 });
  if (r.canceled) return;
  const a = r.assets[0];
  await sendFile(a.uri, a.fileName ?? 'photo.jpg', a.mimeType ?? 'image/jpeg', true);
}

async function pickFile() {
  const r = await File.pickFileAsync({ mimeTypes: FILES });
  if (!r.canceled) await sendFile(r.result.uri, r.result.name, r.result.type || 'application/octet-stream');
}

export default function Camera() {
  const c = useColors(), focused = useIsFocused(), inset = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [reception] = useState(() => new Reception(engine.receiver()));
  const [shown, setShown] = useState<Shown>(reception.shown);
  const stats = useRef(new Stats());
  const [, redraw] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const [taking, setTaking] = useState(false); // the system's camera needs ours to let go
  const close = useCallback(() => setChoosing(false), []);
  const choices: Choice[] = [
    { title: 'Take a picture', icon: 'camera', onPress: () => { setTaking(true); pickPicture(true).catch(cannot).finally(() => setTaking(false)); } },
    { title: 'Photos', icon: 'photo', onPress: () => { pickPicture(false).catch(cannot); } },
    { title: 'From Files', icon: 'folder', onPress: () => { pickFile().catch(cannot); } },
    { title: 'Record audio', icon: 'mic', onPress: () => router.push('/record') },
    { title: 'Type a message', icon: 'keyboard', onPress: () => router.push('/message') },
  ];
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
      {focused && !taking && permission?.granted && (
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
        <RoundButton icon="broadcast" title="Broadcast" color={asking ? c.fg : '#FFFFFF'} onPress={() => setChoosing(true)} />
      </View>
      {choosing && <ChooseSheet choices={choices} onClose={close} />}
    </View>
  );
}

// Darkening at the top and bottom of the camera, behind the mark and the words.
const styles = StyleSheet.create({
  shade: { position: 'absolute', left: 0, right: 0 },
  shadeTop: { top: 0, height: 180, experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0))' },
  shadeBottom: { bottom: 0, height: 280, experimental_backgroundImage: 'linear-gradient(to top, rgba(0, 0, 0, 0.65), rgba(0, 0, 0, 0))' },
});
