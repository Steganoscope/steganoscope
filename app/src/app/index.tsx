// The camera: it feeds every QR code it sees to the engine and draws what arrives onto the code.
// Broadcast asks what to broadcast.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Alert, Image, Linking, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { takeMenu } from '../lib/menu.ts';
import { cameraAction } from '../lib/permission.ts';
import { ChooseSheet, type Choice } from '../components/ChooseSheet.tsx';
import { CloseButton, SaveButton, UndoButton } from '../components/Controls.tsx';
import { Mark } from '../components/Mark.tsx';
import { Hint, type Hinting } from '../components/Hint.tsx';
import { Greeters } from '../components/Greeters.tsx';
import { Overlay } from '../components/Overlay.tsx';
import { ZoomBadge } from '../components/ZoomBadge.tsx';
import { hintAt, wayOut } from '../lib/hints.ts';
import { Card, RoundButton, icons, useColors } from '../components/ui.tsx';
import { useReading } from '../components/useFeedback.ts';
import { Said } from '../components/Said.tsx';
import { useHello } from '../components/useHello.ts';
import { standsDown } from '../lib/standdown.ts';
import { saved, useKnown } from '../components/useKnown.ts';
import { vouchFor } from '../components/useVouch.ts';
import { useSound } from '../components/useSound.ts';
import { useVideo } from '../components/useVideo.ts';
import { statsEnabled } from '../lib/config.ts';
import { engine } from '../lib/engine.ts';
import { cannot, sendFile, watchPreparing } from '../lib/outbox.ts';
import { toQuad, type Point, type Quad } from '../lib/quad.ts';
import { complete, Reception, type Shown } from '../lib/receive.ts';
import { canSave, fileProgress, isDocument } from '../lib/documents.ts';
import { previewing } from '../lib/layers.ts';
import { forgetSaved, prepareSave } from '../lib/save.ts';
import { FILES, pickerOptions } from '../lib/shared.ts';
import { ScanLog } from '../lib/scanlog.ts';
import { Stats } from '../lib/stats.ts';
import { gap, zoomed } from '../lib/zoom.ts';

// A buzz when everything has arrived.
const buzz = () => (Platform.OS === 'android'
  ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm)
  : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)).catch(() => {});

// Without a code of it for this long, the code is out of view. The camera repeats an unchanged code
// in the same place only twice a second, so this must be longer than that.
const GONE_MS = 900;
const UNDO_MS = 5000; // how long closed content can be brought back

// A picture or a short video from the library, or one taken now with the system's camera.
// Each says whether something was picked: cancelling brings the menu back.
async function pickPicture(take: boolean): Promise<boolean> {
  if (take && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Steganoscope may not use the camera.');
  const open = take ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const r = await open(pickerOptions(take));
  if (r.canceled) return false;
  const a = r.assets[0], movie = a.type === 'video';
  await sendFile(a.uri, a.fileName ?? (movie ? 'video.mov' : 'photo.jpg'), a.mimeType ?? (movie ? 'video/quicktime' : 'image/jpeg'), true);
  return true;
}

async function pickFile(): Promise<boolean> {
  const r = await File.pickFileAsync({ mimeTypes: FILES });
  if (r.canceled) return false;
  await sendFile(r.result.uri, r.result.name, r.result.type || 'application/octet-stream');
  return true;
}

export default function Camera() {
  const c = useColors(), focused = useIsFocused(), inset = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [reception] = useState(() => new Reception(engine.receiver()));
  const [shown, setShown] = useState<Shown>(reception.shown);
  const stats = useRef(new Stats());
  const scanLog = useRef(new ScanLog()), logged = useRef(0), completed = useRef('');
  useEffect(() => { ScanLog.active = scanLog.current; return () => { ScanLog.active = null; }; }, []);
  const [, redraw] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const [undoing, setUndoing] = useState(false); // for a few seconds after what was shown is closed, it can be brought back
  // Pinching the view zooms the camera; the badge shows for a moment after the last change.
  const [zoom, setZoom] = useState(0), [zooming, setZooming] = useState(false);
  const pinch = useRef<{ gap: number; zoom: number } | null>(null), zoomNow = useRef(0), zoomTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  zoomNow.current = zoom;
  const touched = (e: { nativeEvent: { touches: readonly { pageX: number; pageY: number }[] } }) => {
    const g = gap(e.nativeEvent.touches);
    if (g === null) { pinch.current = null; return; }
    if (!pinch.current) pinch.current = { gap: g, zoom: zoomNow.current };
    setZoom(zoomed(pinch.current.zoom, pinch.current.gap, g));
    setZooming(true);
    clearTimeout(zoomTimer.current);
    zoomTimer.current = setTimeout(() => setZooming(false), 1500);
  };
  useEffect(() => () => clearTimeout(zoomTimer.current), []);
  const [taking, setTaking] = useState(false); // the system's camera needs ours to let go
  const close = useCallback(() => setChoosing(false), []);
  const choices: Choice[] = [
    { title: 'Take a picture', icon: 'camera', onPress: () => { setTaking(true); pickPicture(true).then(sent => !sent && setChoosing(true), cannot).finally(() => setTaking(false)); } },
    { title: 'Photos', icon: 'photo', onPress: () => { pickPicture(false).then(sent => !sent && setChoosing(true), cannot); } },
    { title: 'From Files', icon: 'folder', onPress: () => { pickFile().then(sent => !sent && setChoosing(true), cannot); } },
    { title: 'Record audio', icon: 'mic', onPress: () => router.push('/record') },
    { title: 'Type a message', icon: 'keyboard', onPress: () => router.push('/message') },
  ];
  useEffect(() => { reception.changed = setShown; }, [reception]);
  useEffect(() => { if (focused && takeMenu()) setChoosing(true); }, [focused]); // back from a screen the menu opened
  useEffect(forgetSaved, []);
  useEffect(() => { if (!statsEnabled) return; const t = setInterval(() => redraw(x => x + 1), 1000); return () => clearInterval(t); }, []); // so the numbers clear when no code comes

  const item = shown.kind === 'content' ? shown.item : null;
  const doc = !!item && isDocument(item.header.mime);
  const done = !!item && (doc ? canSave(item) : complete(item)); // a document is done when its file is whole, whatever pictures are here
  const [muted, setMuted] = useState(false);
  const target = useRef<Quad | null>(null); // where its code was last seen
  const [visible, setVisible] = useState(false);
  const [stopped, setStopped] = useState(false); // paused by the person, as opposed to the code being out of view
  useEffect(() => setStopped(false), [item?.id]);
  const heard = useSound(item, muted, focused && !taking, !visible || stopped);
  const seen = useVideo(item, focused && !taking, !visible || stopped);
  const sound = item?.header.mime.startsWith('video/') ? seen : heard; // a clip is played by its own clock, its sound following it
  const [sticker, setSticker] = useState<string | null>(null); // shown while it is being shared
  const [preparing, setPreparing] = useState(false);
  // The hints: from when the screen opened, ✕ was pressed or the code went out of view.
  const since = useRef(Date.now());
  const [hint, setHint] = useState<Hinting>(null);
  const screen = useWindowDimensions();
  useEffect(() => { since.current = Date.now(); }, [item?.id, visible]);
  useEffect(() => {
    const look = () => {
      const kind = hintAt({ received: !!item, visible }, since.current, Date.now());
      // A code that left the view is pointed to the way it went; one that vanished mid-screen, or nothing yet, gets the viewfinder.
      setHint(prev => {
        const way = kind === 'back' ? wayOut(target.current, screen.width, screen.height) : null;
        return !kind ? null : prev && prev.kind === kind && prev.way === way ? prev : { kind, way };
      });
    };
    look();
    const timer = setInterval(look, 250);
    return () => clearInterval(timer);
  }, [item?.id, visible]);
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
      const prepared = prepareSave(item);
      setSticker(prepared.sticker ?? null);
      await prepared.share();
      // Content from this sender was saved: the shield will show a tick for it from now on.
      const who = await vouchFor(item);
      if (who.signed) saved(who.sender);
    } catch (e) {
      Alert.alert('Cannot save this', (e as Error).message);
    } finally {
      setSticker(null);
    }
  };

  useEffect(() => { if (shown.kind !== 'waiting') setUndoing(false); }, [shown]);
  const asking = !!permission && !permission.granted;
  // The greeting waits for the camera to be allowed, and stands down while a sound or a clip is played; so does feedback, which shares its sound.
  const known = useKnown();
  const playing = standsDown({ asking, mime: item?.header.mime, taking });
  const hello = useHello(playing);
  const reading = useReading({ item, hold: playing, hello });
  const feed = reading.scan;

  const onCode = useCallback(({ data, cornerPoints }: { data: string; cornerPoints?: Point[] }) => {
    const r = reception.scan(data);
    feed(data);
    if (r) target.current = toQuad(cornerPoints) ?? target.current;
    if (!statsEnabled) return;
    const at = Date.now(), log = scanLog.current;
    log.scan(at, data, r?.status ?? '-');
    if (r && completed.current !== r.id && reception.shown.kind === 'content' && complete(reception.shown.item)) { completed.current = r.id; log.event(at, 'complete'); }
    if (log.dirty && at - logged.current > 2000) { // for reading over the cable: Documents/scanlog.csv
      logged.current = at;
      try { const f = new File(Paths.document, 'scanlog.csv'); f.create({ overwrite: true }); f.write(log.text()); } catch {}
    }
    const now = reception.shown.kind === 'content' ? reception.shown.item : null;
    stats.current.scan(Date.now(), r && now ? { id: r.id, n: now.parts.length, len: now.parts.reduce((n, p) => n + (p?.length ?? 0), 0), rank: now.got } : null);
    redraw(x => x + 1);
  }, [reception, feed]);

  // Back to how the screen was when the app was first opened; a broadcast still in view is received again.
  const startOver = () => {
    target.current = null; completed.current = ''; since.current = Date.now();
    scanLog.current.event(Date.now(), 'dismissed');
    stats.current = new Stats();
    setMuted(false); setStopped(false); setSticker(null); setChoosing(false);
    reception.dismiss();
    setUndoing(reception.canUndo);
  };
  const undo = () => { reception.undo(); setUndoing(false); };
  const expire = () => { reception.drop(); setUndoing(false); };

  return (
    <View style={{ flex: 1, backgroundColor: asking ? c.bg : '#000' }} onTouchStart={touched} onTouchMove={touched} onTouchEnd={touched} onTouchCancel={touched}>
      {focused && !asking && <StatusBar style="light" />}
      {focused && !taking && permission?.granted && (
        <CameraView style={StyleSheet.absoluteFill} facing="back" zoom={zoom} autofocus="off" // "off" is continuous focus; "on" would lock it after the first
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onCode} />
      )}
      {!asking && <ZoomBadge zoom={zoom} visible={zooming} top={inset.top + 8 + (130 * 84) / 216 + 12} />}
      {item && <Overlay item={item} target={target} visible={visible} sound={sound} muted={muted} paused={stopped} onMute={() => setMuted(!muted)} onPause={() => setStopped(!stopped)} greeted={hello.greeted} known={known} />}
      {!asking && <>
        <View style={[styles.shade, styles.shadeTop]} pointerEvents="none" />
        <View style={[styles.shade, styles.shadeBottom]} pointerEvents="none" />
      </>}
      <View pointerEvents="box-none" style={{ flex: 1, alignItems: 'center', gap: 16, padding: 16, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 16 }}>
        {asking ? (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 24 }}>
            <Mark width={260} />
            <SymbolView name={icons.scan} size={110} tintColor={c.accent} />
            {cameraAction(permission) === 'settings'
              ? <RoundButton icon="gear" title="Open Settings to allow the camera" onPress={() => Linking.openSettings()} />
              : <RoundButton icon="camera" title="Allow camera" onPress={requestPermission} />}
          </View>
        ) : (
          <>
            <Mark width={130} onDark />
            <View style={{ flex: 1 }} pointerEvents="none" />
          </>
        )}
        <View style={{ alignSelf: 'stretch', gap: 12 }} pointerEvents="box-none">
          {shown.kind === 'error' && (
            <View style={{ alignItems: 'center' }} accessible accessibilityLabel={`Cannot open this: ${shown.message}`}>
              <Card><SymbolView name={icons.warning} size={40} tintColor={c.danger} /></Card>
            </View>
          )}
          {preparing && (
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
              <ActivityIndicator color="#fff" />
            </View>
          )}
          {statsEnabled && <Text style={styles.stats}>{stats.current.live(Date.now()) ?? ' '}</Text>}
        </View>
        <View style={{ alignSelf: 'stretch', alignItems: 'center' }} pointerEvents="box-none">
          <RoundButton icon="broadcast" title="Broadcast" onPress={() => setChoosing(true)} />
          {(item || shown.kind === 'error') && <View style={styles.close}><CloseButton onPress={startOver} /></View>}
          {undoing && shown.kind === 'waiting' && <View style={styles.close}><UndoButton ms={UNDO_MS} onPress={undo} onExpire={expire} /></View>}
          {item && <View style={styles.save}><SaveButton progress={doc ? fileProgress(item) : item.got / item.parts.length} early={!doc && previewing(item)} onPress={save} /></View>}
        </View>
      </View>
      {!asking && !preparing && <Hint hint={hint} />}
      {/* What this phone just told the sender, as the sender sees it: the same picture, over what is read. The shield stays where it is. */}
      {!asking && <View pointerEvents="none" style={StyleSheet.absoluteFill}><View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Said say={reading.say} plate ink="#FFFFFF" /></View></View>}
      {sticker && (
        <View style={styles.preview} pointerEvents="none">
          <Image source={{ uri: sticker }} style={{ width: 300, height: 260, transform: [{ rotate: '-4deg' }] }} resizeMode="contain" accessibilityLabel="Your sticker" />
        </View>
      )}
      {/* Roaming anywhere, before anyone sends or receives; none while something is arriving. */}
      {!asking && !item && <Greeters roster={hello.roster} place={{ width: screen.width, height: screen.height, avoid: null, top: inset.top }} />}
      {choosing && <ChooseSheet choices={choices} anchor={{ x: screen.width / 2, y: screen.height - (inset.bottom + 16) - 36 }} onClose={close} />}
    </View>
  );
}

// Darkening at the top and bottom of the camera, behind the mark and the words.
const styles = StyleSheet.create({
  stats: { color: '#FFFFFF', fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 13, textAlign: 'center', textShadowColor: 'rgba(0, 0, 0, 0.8)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  close: { position: 'absolute', left: 62, top: 12 },
  save: { position: 'absolute', right: 62, top: 12 },
  preview: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.6)', alignItems: 'center', paddingTop: 120 },
  shade: { position: 'absolute', left: 0, right: 0 },
  shadeTop: { top: 0, height: 180, experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0))' },
  shadeBottom: { bottom: 0, height: 280, experimental_backgroundImage: 'linear-gradient(to top, rgba(0, 0, 0, 0.65), rgba(0, 0, 0, 0))' },
});
