// The camera: it feeds every QR code it sees to the engine and shows what arrives. Broadcast asks what
// to broadcast.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChooseSheet, type Choice } from '../components/ChooseSheet.tsx';
import { Mark } from '../components/Mark.tsx';
import { Received } from '../components/Received.tsx';
import { Button, Caption, Card, Label, RoundButton, kb, useColors } from '../components/ui.tsx';
import { statsEnabled } from '../lib/config.ts';
import { engine } from '../lib/engine.ts';
import { cannot, sendFile } from '../lib/outbox.ts';
import { Reception, type Shown } from '../lib/receive.ts';
import { SHOWABLE } from '../lib/shared.ts';
import { Stats } from '../lib/stats.ts';

async function pickPhoto() {
  // "Compatible" has an iPhone hand over JPEG and H.264, which the other phone can show, not HEIC.
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'], quality: 1,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (r.canceled) return;
  const a = r.assets[0];
  await sendFile(a.uri, a.fileName ?? 'photo.jpg', a.mimeType ?? 'image/jpeg', true);
}

async function pickFile() {
  const r = await File.pickFileAsync({ mimeTypes: SHOWABLE });
  if (!r.canceled) await sendFile(r.result.uri, r.result.name, r.result.type || 'application/octet-stream');
}

// The system's camera records. Medium quality and 20 seconds keep the result broadcastable.
async function recordVideo() {
  try {
    if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Steganoscope may not use the camera.');
    const r = await ImagePicker.launchCameraAsync({
      mediaTypes: ['videos'], videoMaxDuration: 20, videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    });
    if (r.canceled) return;
    const a = r.assets[0];
    await sendFile(a.uri, a.fileName ?? 'video.mov', a.mimeType ?? 'video/quicktime', true);
  } catch (e) {
    cannot(e);
  }
}

export default function Camera() {
  const c = useColors(), focused = useIsFocused(), inset = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [reception] = useState(() => new Reception(engine.receiver()));
  const [shown, setShown] = useState<Shown>(reception.shown);
  const stats = useRef(new Stats());
  const [, redraw] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const [filming, setFilming] = useState(false); // the system's camera needs ours to let go
  const close = useCallback(() => setChoosing(false), []);
  const choices: Choice[] = [
    { title: 'Photo or video', icon: 'photo', onPress: () => { pickPhoto().catch(cannot); } },
    { title: 'From Files', icon: 'folder', onPress: () => { pickFile().catch(cannot); } },
    { title: 'Type a message', icon: 'keyboard', onPress: () => router.push('/message') },
    { title: 'Record audio', icon: 'mic', onPress: () => router.push('/record') },
  ];
  // Not on Android: its camera apps cannot be asked for a size small enough to broadcast.
  if (Platform.OS === 'ios') choices.push({ title: 'Record video', icon: 'video', onPress: () => { setFilming(true); recordVideo().finally(() => setFilming(false)); } });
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
      {focused && !filming && permission?.granted && (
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
