// Settings fixed at build time (app.config.ts). The app keys are not here: they are compiled into
// the native code (native/scripts/keys.mjs).
import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as { sharing?: boolean; stats?: boolean };

// False in personal-team iOS builds, which have no App Group; expo-sharing throws without one.
export const sharingEnabled = extra.sharing !== false;

// Receive statistics for measuring transfers (STEGANOSCOPE_STATS=1 at build time).
export const statsEnabled = extra.stats === true;
