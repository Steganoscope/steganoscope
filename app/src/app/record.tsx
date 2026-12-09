// Record sound to broadcast: one button to start, and the same one to stop and broadcast.
import { AudioQuality, IOSOutputFormat, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState, type RecordingOptions } from 'expo-audio';
import { File } from 'expo-file-system';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Close } from '../components/Close.tsx';
import { Caption, RoundButton, useColors } from '../components/ui.tsx';
import { cannot, sendFile } from '../lib/outbox.ts';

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

export default function Record() {
  useKeepAwake();
  const c = useColors(), inset = useSafeAreaInsets();
  const recorder = useAudioRecorder(OPTIONS);
  const { isRecording, durationMillis, metering } = useAudioRecorderState(recorder, 100);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const busy = useRef(false); // starting or stopping, so that a second tap does nothing
  const unsent = useRef<string | null>(null); // the file being recorded into

  // The loudness in decibels (0 is the loudest) scrolls past as bars.
  useEffect(() => {
    if (isRecording) setLevels(l => [...l.slice(1), Math.max(0, Math.min(1, ((metering ?? -50) + 50) / 50))]);
  }, [isRecording, durationMillis, metering]);

  // Leaving without broadcasting throws the recording away. (The recorder stops itself when released.)
  useEffect(() => () => {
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
  };

  const finish = async () => {
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    const { uri } = recorder;
    unsent.current = null;
    if (uri) await sendFile(uri, 'recording.m4a', 'audio/mp4', true);
  };

  const press = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await (unsent.current ? finish() : start());
    } catch (e) {
      cannot(e);
    } finally {
      busy.current = false;
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 16, paddingHorizontal: 16 }}>
      <Close />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 32 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 120 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {levels.map((level, i) => (
            <View key={i} style={{ width: 4, height: 4 + level * 116, borderRadius: 2, backgroundColor: c.accent }} />
          ))}
        </View>
        <Caption color={isRecording ? c.fg : c.dim} size={48}>{clock(isRecording ? durationMillis : 0)}</Caption>
      </View>
      <RoundButton icon={isRecording ? 'stop' : 'mic'} title={isRecording ? 'Stop and broadcast' : 'Record'} color={c.fg} onPress={press} />
    </View>
  );
}
