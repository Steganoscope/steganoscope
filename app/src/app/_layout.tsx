import { File } from 'expo-file-system';
import { Stack, usePathname } from 'expo-router';
import { useIncomingShare } from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { Label, Screen } from '../components/ui.tsx';
import { sharingEnabled } from '../lib/config.ts';
import { engineError } from '../lib/engine.ts';
import { cannot, send, sendText } from '../lib/outbox.ts';
import { leftBy } from '../lib/route.ts';
import { SendLog } from '../lib/sendlog.ts';
import { readShared } from '../lib/shared.ts';
import { keepSendLog } from '../lib/sendlogfile.ts';

keepSendLog();

// Broadcasts what another app shares to Steganoscope.
function IncomingShare() {
  const { sharedPayloads, resolvedSharedPayloads, error, clearSharedPayloads, refreshSharePayloads } = useIncomingShare();
  const reading = useRef(false);

  useEffect(() => {
    const raw = sharedPayloads[0], found = resolvedSharedPayloads[0];
    if (!raw || (!found && !error) || reading.current) return;
    reading.current = true;
    (async () => {
      try {
        if (raw.shareType === 'text' || raw.shareType === 'url') {
          await sendText(raw.value, true);
          return;
        }
        // The resolved copy first, then the address the other app gave.
        const uris = [found?.contentUri, raw.value].filter((u): u is string => !!u && /^(file|content):/.test(u));
        const bytes = await readShared(found?.contentSize ?? null, uris.map(uri => () => new File(uri).bytes()));
        await send({ name: found?.originalName ?? 'file', mime: found?.contentMimeType ?? raw.mimeType ?? 'application/octet-stream', bytes }, true);
      } catch (e) {
        cannot(e);
      } finally {
        clearSharedPayloads();
        refreshSharePayloads(); // so that sharing the same thing again is noticed
        reading.current = false;
      }
    })();
  }, [sharedPayloads, resolvedSharedPayloads, error, clearSharedPayloads, refreshSharePayloads]);
  return null;
}

export default function Layout() {
  const path = usePathname();
  useEffect(() => { SendLog.note('screen', path); }, [path]); // for the send log: which screen is in front
  if (engineError) return <Screen style={{ justifyContent: 'center' }}><Label>{engineError}</Label></Screen>;
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }}
        screenListeners={({ route }) => ({ beforeRemove: e => { SendLog.note('left', route.name, leftBy(e.data.action.type)); } })}>
        <Stack.Screen name="index" />
        <Stack.Screen name="message" options={{ gestureEnabled: true, fullScreenGestureEnabled: false }} />
        <Stack.Screen name="record" options={{ gestureEnabled: true, fullScreenGestureEnabled: false }} />
        <Stack.Screen name="choose" options={{ gestureEnabled: true, fullScreenGestureEnabled: false }} />
        <Stack.Screen name="broadcast" options={{ gestureEnabled: true, fullScreenGestureEnabled: false }} />
      </Stack>
      {sharingEnabled && <IncomingShare />}
    </>
  );
}
