import { File } from 'expo-file-system';
import { Stack } from 'expo-router';
import { useIncomingShare } from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { Label, Screen } from '../components/ui.tsx';
import { sharingEnabled } from '../lib/config.ts';
import { engineError } from '../lib/engine.ts';
import { send } from '../lib/outbox.ts';
import { readShared } from '../lib/shared.ts';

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
          send({ name: 'text.txt', mime: 'text/plain', bytes: new TextEncoder().encode(raw.value) });
          return;
        }
        // The resolved copy first, then the address the other app gave.
        const uris = [found?.contentUri, raw.value].filter((u): u is string => !!u && /^(file|content):/.test(u));
        const bytes = await readShared(found?.contentSize ?? null, uris.map(uri => () => new File(uri).bytes()));
        send({ name: found?.originalName ?? 'file', mime: found?.contentMimeType ?? raw.mimeType ?? 'application/octet-stream', bytes });
      } catch (e) {
        Alert.alert('Cannot broadcast this', (e as Error).message);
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
  if (engineError) return <Screen style={{ justifyContent: 'center' }}><Label>{engineError}</Label></Screen>;
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="broadcast" options={{ presentation: 'fullScreenModal' }} />
      </Stack>
      {sharingEnabled && <IncomingShare />}
    </>
  );
}
