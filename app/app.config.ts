// App configuration. Build-time settings come from the environment, or app/.env.local:
//   APP_KEYS      sealing keys (base64url, 32 bytes), comma-separated, current first; everything
//                 sent is sealed with the first, and any of them opens what is received. They are
//                 compiled into the native code (native/scripts/keys.mjs), not put in this config.
//   STEGANOSCOPE_IOS_PERSONAL_TEAM set to 1 to build for an iPhone with a free Apple ID: a personal team cannot
//                 sign Associated Domains, so app links are left out, and sharing into the app with them.
//   STEGANOSCOPE_IOS_APP_GROUPS set to 1 with the above to keep the iOS share extension (and its App Group), which a personal team can sign.
//   STEGANOSCOPE_STATS set to 1 to show receive statistics (codes per second, duplicates) on the camera screen.
//   STEGANOSCOPE_RELEASE set to 1 for store builds: APP_KEYS becomes mandatory and Android loses the
//                 INTERNET permission, which only the development server needs.
import type { ConfigContext, ExpoConfig } from 'expo/config';

const personalTeam = process.env.STEGANOSCOPE_IOS_PERSONAL_TEAM === '1';
const iosSharing = !personalTeam || process.env.STEGANOSCOPE_IOS_APP_GROUPS === '1';
const release = process.env.STEGANOSCOPE_RELEASE === '1' || process.env.EAS_BUILD_PROFILE === 'production';

// What iOS says when it asks. Several plugins set these, so they share one wording.
const camera = 'Steganoscope reads QR codes on another screen, and takes the pictures you choose to broadcast.';
const microphone = 'Steganoscope records sound when you record something to broadcast, and listens for the greetings of other phones nearby.';

// The iOS share sheet offers the app for exactly one picture, audio file, video, document (PDF, DOC, DOCX), piece of text or web link. A file's
// address counts as a link too, so other kinds of file are ruled out there.
const conforms = (type: string) => `ANY $a.registeredTypeIdentifiers UTI-CONFORMS-TO "${type}"`;
const shareRule = `SUBQUERY(extensionItems, $item, SUBQUERY($item.attachments, $a, ${conforms('public.image')} OR ${conforms('public.audio')} OR ${conforms('public.movie')} OR ${conforms('public.plain-text')} OR ${conforms('com.adobe.pdf')} OR ${conforms('com.microsoft.word.doc')} OR ${conforms('org.openxmlformats.wordprocessingml.document')} OR (${conforms('public.url')} AND NOT ${conforms('public.file-url')})).@count == 1).@count == 1`;

if (release && !process.env.APP_KEYS?.trim()) throw new Error('release builds need APP_KEYS');

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Steganoscope',
  slug: 'steganoscope',
  scheme: 'steganoscope',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'app.steganoscope',
    supportsTablet: true,
    ...(personalTeam ? {} : { associatedDomains: ['applinks:steganoscope.app'] }),
  },
  android: {
    package: 'app.steganoscope',
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#F4F7F9' },
    // Only the camera is needed. The app sets its own window's brightness, not the system's; the
    // development server needs the network and overlays, which release builds drop.
    blockedPermissions: [
      'android.permission.WRITE_SETTINGS', 'android.permission.VIBRATE', 'android.permission.WRITE_EXTERNAL_STORAGE',
      ...(release ? ['android.permission.INTERNET', 'android.permission.SYSTEM_ALERT_WINDOW'] : []),
    ],
    intentFilters: [{
      action: 'VIEW',
      autoVerify: true,
      category: ['BROWSABLE', 'DEFAULT'],
      data: [{ scheme: 'https', host: 'steganoscope.app', pathPrefix: '/SCAN' }, { scheme: 'https', host: 'steganoscope.app', pathPrefix: '/scan' }],
    }],
  },
  plugins: [
    'expo-router',
    // Apps built with the iOS 27 SDK are killed at launch without the scene life cycle. Part of Expo's
    // template from SDK 58 on, where this line can go.
    ['expo-build-properties', { ios: { enableSceneSupport: true } }],
    ['expo-splash-screen', {
      image: './assets/splash.png', imageWidth: 240, resizeMode: 'contain', backgroundColor: '#F4F7F9',
      dark: { image: './assets/splash-dark.png', backgroundColor: '#0A1E2C' },
    }],
    ['expo-camera', { cameraPermission: camera, microphonePermission: microphone, barcodeScannerEnabled: true }],
    // No cameraPermission: false here, which would remove the camera permission for the whole app.
    ['expo-image-picker', { photosPermission: 'Steganoscope sends photos you choose as QR codes.', cameraPermission: camera, microphonePermission: microphone }],
    // Recording only: nothing plays in the background.
    ['expo-audio', { microphonePermission: microphone, enableBackgroundPlayback: false }],
    // Other apps can share a picture, an audio file, a video (iPhone only), a document, text or a link to Steganoscope, to broadcast it.
    ['expo-sharing', {
      ios: { enabled: iosSharing, activationRule: shareRule },
      android: { enabled: true, singleShareMimeTypes: ['image/*', 'audio/*', 'text/plain', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'] },
    }],
    // On Android, selected text can also be broadcast straight from the menu over the selection.
    './plugins/selection.js',
  ],
  extra: { sharing: iosSharing, stats: process.env.STEGANOSCOPE_STATS === '1' },
});
