// App configuration. Build-time settings come from the environment, or app/.env.local:
//   APP_KEYS      sealing keys (base64url, 32 bytes), comma-separated, current first; everything
//                 sent is sealed with the first, and any of them opens what is received. They are
//                 compiled into the native code (native/scripts/keys.mjs), not put in this config.
//   STEGANOSCOPE_IOS_PERSONAL_TEAM set to 1 to build for an iPhone with a free Apple ID: a personal team cannot
//                 sign Associated Domains or App Groups, so app links and sharing into the app are left out.
//   STEGANOSCOPE_STATS set to 1 to show receive statistics (codes per second, duplicates) on the camera screen.
//   STEGANOSCOPE_RELEASE set to 1 for store builds: APP_KEYS becomes mandatory and Android loses the
//                 INTERNET permission, which only the development server needs.
import type { ConfigContext, ExpoConfig } from 'expo/config';

const personalTeam = process.env.STEGANOSCOPE_IOS_PERSONAL_TEAM === '1';
const release = process.env.STEGANOSCOPE_RELEASE === '1' || process.env.EAS_BUILD_PROFILE === 'production';

// What iOS says when it asks. Several plugins set these, so they share one wording.
const camera = 'Steganoscope reads QR codes on another screen, and films when you record a video to broadcast.';
const microphone = 'Steganoscope records sound when you record something to broadcast.';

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
    // Only the camera and microphone are needed. The app sets its own window's brightness, not the
    // system's; the development server needs the network and overlays, which release builds drop.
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
    ['expo-image-picker', { photosPermission: 'Steganoscope sends photos you choose as QR codes.', microphonePermission: microphone }],
    // Recording only: nothing plays in the background.
    ['expo-audio', { microphonePermission: microphone, enableBackgroundPlayback: false }],
    // Other apps can share a file or text to Steganoscope, to broadcast it.
    ['expo-sharing', {
      ios: { enabled: !personalTeam, activationRule: { supportsFileWithMaxCount: 1, supportsImageWithMaxCount: 1, supportsMovieWithMaxCount: 1 } },
      android: { enabled: true, singleShareMimeTypes: ['image/*', 'video/*', 'audio/*', 'text/plain'] },
    }],
  ],
  extra: { sharing: !personalTeam, stats: process.env.STEGANOSCOPE_STATS === '1' },
});
