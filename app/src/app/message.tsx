// Type a message to broadcast.
import { useState } from 'react';
import { KeyboardAvoidingView, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Back } from '../components/Back.tsx';
import { RoundButton, rounded, useColors } from '../components/ui.tsx';
import { cannot, sendText } from '../lib/outbox.ts';
import { SendLog } from '../lib/sendlog.ts';

export default function Message() {
  const c = useColors(), inset = useSafeAreaInsets();
  const [text, setText] = useState('');

  const broadcast = () => { SendLog.note('tap', 'Broadcast'); sendText(text).catch(cannot); };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView style={{ flex: 1, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 12, paddingHorizontal: 16, gap: 12 }}>
        <Back />
        <TextInput value={text} onChangeText={setText} multiline autoFocus cursorColor={c.accent} selectionColor={c.accent} accessibilityLabel="Message"
          style={{ flex: 1, color: c.fg, fontFamily: rounded, fontSize: 28, textAlignVertical: 'top' }} />
        <RoundButton icon="broadcast" title="Broadcast" onPress={broadcast} disabled={!text.trim()} />
      </KeyboardAvoidingView>
    </KeyboardAvoidingView>
  );
}
