// Type a message to broadcast.
import { useState } from 'react';
import { KeyboardAvoidingView, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Close } from '../components/Close.tsx';
import { RoundButton, rounded, useColors } from '../components/ui.tsx';
import { cannot, sendText } from '../lib/outbox.ts';

export default function Message() {
  const c = useColors(), inset = useSafeAreaInsets();
  const [text, setText] = useState('');

  const broadcast = () => sendText(text).catch(cannot);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView style={{ flex: 1, paddingTop: inset.top + 8, paddingBottom: inset.bottom + 12, paddingHorizontal: 16, gap: 12 }}>
        <Close />
        <TextInput value={text} onChangeText={setText} multiline autoFocus placeholder="Type a message"
          placeholderTextColor={c.dim} cursorColor={c.accent} selectionColor={c.accent} accessibilityLabel="Message"
          style={{ flex: 1, color: c.fg, fontFamily: rounded, fontSize: 28, textAlignVertical: 'top' }} />
        <RoundButton icon="broadcast" title="Broadcast" color={c.fg} onPress={broadcast} disabled={!text.trim()} />
      </KeyboardAvoidingView>
    </KeyboardAvoidingView>
  );
}
