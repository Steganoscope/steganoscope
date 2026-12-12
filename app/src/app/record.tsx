// Record sound to broadcast: one button to start and to stop; the take is then kept, to hear, to redo or to broadcast.
import { useHello } from '../components/useHello.ts';
import { AudioQuality, IOSOutputFormat, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState, type RecordingOptions } from 'expo-audio';
import { File } from 'expo-file-system';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { Alert, Linking, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Back } from '../components/Back.tsx';
import { Caption, RoundButton, icons, useColors } from '../components/ui.tsx';
import { cannot, sendFile } from '../lib/outbox.ts';
import { buttons, step, type Stage } from '../lib/recording.ts';

// Mono AAC. It is saved anew, smaller, before it is broadcast (lib/prepare.ts), so it is recorded with
// room to spare.
const OPTIONS: RecordingOptions = {
  extension: '.m4a', sampleRate: 44100, numberOfChannels: 1, bitRate: 64000, isMeteringEnabled: true,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM },
  web: {},
};
const BARS = 40;

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

// A smaller round button beside the main one.
function Side({ icon, title, onPress }: { icon: 'undo' | 'play' | 'pause'; title: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title}
      style={({ pressed }) => ({ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: c.card, opacity: pressed ? 0.7 : 1 })}>
      <SymbolView name={icons[icon]} size={22} tintColor={c.dim} />
    </Pressable>
  );
}

export default function Record() {
  useHello(true); // recording and playing a take need the phone's sound session, which the greeting holds for its microphone
  useKeepAwake();
  const c = useColors(), inset = useSafeAreaInsets();
  const recorder = useAudioRecorder(OPTIONS);
  const { isRecording, durationMillis, metering } = useAudioRecorderState(recorder, 100);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const busy = useRef(false); // starting or stopping, so that a second tap does nothing
  const unsent = useRef<string | null>(null); // the file being recorded into, or recorded
  const [stage, setStage] = useState<Stage>('idle');
  const [took, setTook] = useState<{ uri: string; ms: number } | null>(null); // the take, once stopped
  const player = useAudioPlayer(took?.uri ?? null);
  const hearing = useAudioPlayerStatus(player).playing;
  const gone = useRef(false); // the screen has been left

  // The loudness in decibels (0 is the loudest) scrolls past as bars.
  useEffect(() => {
    if (isRecording) setLevels(l => [...l.slice(1), Math.max(0, Math.min(1, ((metering ?? -50) + 50) / 50))]);
  }, [isRecording, durationMillis, metering]);

  // Leaving without broadcasting throws the recording away. (The recorder stops itself when released.)
  useEffect(() => () => {
    gone.current = true;
    if (!unsent.current) return;
    try { new File(unsent.current).delete(); } catch {}
    setAudioModeAsync({ allowsRecording: false }).catch(() => {});
  }, []);

  const start = async () => {
    if (!(await requestRecordingPermissionsAsync()).granted) {
      Alert.alert('No microphone', 'Allow Steganoscope to use the microphone to record sound.',
        [{ text: 'Open Settings', onPress: () => Linking.openSettings() }, { text: 'Cancel', style: 'cancel' }]);
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    unsent.current = recorder.uri;
    setLevels(Array(BARS).fill(0));
    setStage(step('idle', 'record'));
  };

  const again = () => {
    player.pause();
    if (unsent.current) { try { new File(unsent.current).delete(); } catch {} }
    unsent.current = null;
    setTook(null);
    setLevels(Array(BARS).fill(0));
    setStage(step('recorded', 'again'));
  };

  // Heard from its start each time it is played.
  const hear = () => {
    if (hearing) { player.pause(); return; }
    player.seekTo(0);
    player.play();
  };

  const finish = async () => {
    const ms = durationMillis;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    const { uri } = recorder;
    if (!uri) { unsent.current = null; setStage('idle'); return; }
    unsent.current = uri;
    setTook({ uri, ms });
    setStage(step('recording', 'stop'));
  };

  // The take stays where it is (and is thrown away on leaving), so that coming back from Broadcast finds it.
  const send = async () => {
    player.pause();
    if (took) await sendFile(took.uri, 'recording.m4a', 'audio/mp4');
  };

  const press = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await (stage === 'recorded' ? send() : stage === 'recording' ? finish() : start());
    } catch (e) {
      cannot(e);
    } finally {
      busy.current = false;
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 16, paddingHorizontal: 16 }}>
      <Back />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 32 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 120 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {levels.map((level, i) => (
            <View key={i} style={{ width: 4, height: 4 + level * 116, borderRadius: 2, backgroundColor: c.accent }} />
          ))}
        </View>
        <Caption color={stage === 'idle' ? c.dim : c.fg} size={48}>{clock(stage === 'recorded' ? took?.ms ?? 0 : isRecording ? durationMillis : 0)}</Caption>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24 }}>
        {buttons(stage).map(b => b === 'again' ? <Side key={b} icon="undo" title="Record again" onPress={again} />
          : b === 'play' ? <Side key={b} icon={hearing ? 'pause' : 'play'} title={hearing ? 'Pause' : 'Listen'} onPress={hear} />
          : <RoundButton key={b} icon={b === 'record' ? 'mic' : b === 'stop' ? 'stop' : 'broadcast'} title={b === 'record' ? 'Record' : b === 'stop' ? 'Stop' : 'Broadcast'} onPress={press} />)}
      </View>
    </View>
  );
}
