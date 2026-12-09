// The camera: it feeds every QR code it sees to the engine and draws what arrives onto the code.
// Broadcast asks what to broadcast.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChooseSheet, type Choice } from '../components/ChooseSheet.tsx';
import { CloseButton, MuteButton, SaveButton } from '../components/Controls.tsx';
import { Mark } from '../components/Mark.tsx';
import { Overlay } from '../components/Overlay.tsx';
import { Button, Caption, Card, Label, RoundButton, useColors } from '../components/ui.tsx';
import { useSound } from '../components/useSound.ts';
import { statsEnabled } from '../lib/config.ts';
import { engine } from '../lib/engine.ts';
import { cannot, sendFile, watchPreparing } from '../lib/outbox.ts';
import { toQuad, type Point, type Quad } from '../lib/quad.ts';
import { complete, Reception, type Shown } from '../lib/receive.ts';
import { forgetSaved, prepareSave } from '../lib/save.ts';
import { FILES } from '../lib/shared.ts';
import { Stats } from '../lib/stats.ts';

// A buzz when everything has arrived.
const buzz = () => (Platform.OS === 'android'
  ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm)
  : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)).catch(() => {});

// Without a code of it for this long, the code is out of view. The camera repeats an unchanged code
// in the same place only twice a second, so this must be longer than that.
const GONE_MS = 900;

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
  useEffect(forgetSaved, []);

  const item = shown.kind === 'content' ? shown.item : null;
  const done = !!item && complete(item);
  const [muted, setMuted] = useState(false);
  const target = useRef<Quad | null>(null); // where its code was last seen
  const [visible, setVisible] = useState(false);
  const sound = useSound(item, muted, focused && !taking, !visible);
  const [sticker, setSticker] = useState<string | null>(null); // shown while it is being shared
  const [preparing, setPreparing] = useState(false);
  useEffect(() => watchPreparing(setPreparing), []);
  useEffect(() => { if (done) buzz(); }, [done, item?.id]);
  useEffect(() => {
    if (!item) return;
    const look = () => setVisible(focused && !!target.current && Date.now() - reception.seenAt < GONE_MS);
    look();
    const timer = setInterval(look, 150);
    return () => { clearInterval(timer); setVisible(false); };
  }, [item?.id, focused, reception]);

  const save = async () => {
    if (!item) return;
    try {
      const saved = prepareSave(item);
      setSticker(saved.sticker ?? null);
      await saved.share();
    } catch (e) {
      Alert.alert('Cannot save this', (e as Error).message);
    } finally {
      setSticker(null);
    }
  };

  const onCode = useCallback(({ data, cornerPoints }: { data: string; cornerPoints?: Point[] }) => {
    const r = reception.scan(data);
    if (r) target.current = toQuad(cornerPoints) ?? target.current;
    if (!statsEnabled) return;
    const now = reception.shown.kind === 'content' ? reception.shown.item : null;
    stats.current.scan(Date.now(), r && now ? { id: r.id, n: now.parts.length, len: now.parts.reduce((n, p) => n + (p?.length ?? 0), 0), rank: now.got } : null);
    if (r && now && complete(now)) { stats.current.finish(r.id); console.log(stats.current.report()); }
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
      {item && <Overlay item={item} target={target} visible={visible} sound={sound} />}
      {!asking && <>
        <View style={[styles.shade, styles.shadeTop]} pointerEvents="none" />
        <View style={[styles.shade, styles.shadeBottom]} pointerEvents="none" />
      </>}
      <View pointerEvents="box-none" style={{ flex: 1, alignItems: 'center', gap: 16, padding: 16, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 16 }}>
        {asking ? (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 24 }}>
            <Mark width={260} />
            <Label>Point your camera at a QR stream to receive it.</Label>
            <Button kind="primary" icon="camera" title="Allow camera" onPress={requestPermission} />
          </View>
        ) : (
          <>
            <Mark width={130} onDark />
            <View style={{ flex: 1 }} pointerEvents="none" />
            {shown.kind === 'waiting' && !preparing && <Caption color="#FFFFFF">Point at a QR stream</Caption>}
            {item && !visible && <Caption color="#FFFFFF">Point back at the code</Caption>}
          </>
        )}
        <View style={{ alignSelf: 'stretch', gap: 12 }} pointerEvents="box-none">
          {shown.kind === 'error' && <Card><Label>Cannot open this: {shown.message}.</Label></Card>}
          {preparing && (
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
              <ActivityIndicator color="#fff" />
              <Caption color="#FFFFFF">Preparing…</Caption>
            </View>
          )}
          {statsEnabled && <Card><Label dim size={13}>{stats.current.live(Date.now()) ?? stats.current.report() ?? 'stats on: waiting for codes'}</Label></Card>}
        </View>
        <View style={{ alignSelf: 'stretch', alignItems: 'center' }} pointerEvents="box-none">
          <RoundButton icon="broadcast" title="Broadcast" color={asking ? c.fg : '#FFFFFF'} onPress={() => setChoosing(true)} />
          {done && <View style={styles.close}><CloseButton onPress={() => { target.current = null; reception.dismiss(); }} /></View>}
          {item && <View style={styles.save}><SaveButton progress={item.got / item.parts.length} onPress={save} /></View>}
          {item?.header.mime.startsWith('audio/') && <View style={styles.mute}><MuteButton muted={muted} onPress={() => setMuted(!muted)} /></View>}
        </View>
      </View>
      {sticker && (
        <View style={styles.preview} pointerEvents="none">
          <Image source={{ uri: sticker }} style={{ width: 260, height: 260, transform: [{ rotate: '-4deg' }] }} accessibilityLabel="Your sticker" />
        </View>
      )}
      {choosing && <ChooseSheet choices={choices} onClose={close} />}
    </View>
  );
}

// Darkening at the top and bottom of the camera, behind the mark and the words.
const styles = StyleSheet.create({
  close: { position: 'absolute', left: 62, top: 12 },
  save: { position: 'absolute', right: 62, top: 12 },
  mute: { position: 'absolute', right: 0, top: 12 },
  preview: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.6)', alignItems: 'center', paddingTop: 120 },
  shade: { position: 'absolute', left: 0, right: 0 },
  shadeTop: { top: 0, height: 180, experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0))' },
  shadeBottom: { bottom: 0, height: 280, experimental_backgroundImage: 'linear-gradient(to top, rgba(0, 0, 0, 0.65), rgba(0, 0, 0, 0))' },
});
