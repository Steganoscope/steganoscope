// One greeting for the whole app (lib/hello.ts): it runs while a screen that shows the creatures is open, the app is in
// front and nothing else is using the sound, and stops otherwise. A phone with no key of its own (no secure hardware),
// a build with no sound for it (Android, for now) or a microphone that may not be used has no greeting. The phone's
// own creature is never shown.
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import audio from '../../modules/steganoscope-audio';
import keys from '../../modules/steganoscope-keys';
import { engine } from '../lib/engine.ts';
import { emptyRoster, greeted as isGreeted, type Roster } from '../lib/greeters.ts';
import { TRIAL_TUNES } from '../lib/chirp.ts';
import { statsEnabled } from '../lib/config.ts';
import { Hello, type Ears } from '../lib/hello.ts';
import { keepHeard } from '../lib/heardfile.ts';
import { SendLog } from '../lib/sendlog.ts';
import { shareEars } from '../lib/sharedears.ts';

type State = { own: Uint8Array | null; ears: Ears | null; version: number };

let hello: Hello | null = null;
let state: State = { own: null, ears: null, version: 0 };
let shared: Ears | null = null; // the one microphone session, used by the greeting and by feedback
let users = 0, holds = 0, active = AppState.currentState === 'active';
let building = false, gaveUp = false;
const listeners = new Set<() => void>();

// What the greeting does, in the send log of a build made for measuring (a line is `hello`, what, and its detail, without commas).
const note = (what: string, detail = '') => SendLog.note('hello', what, detail.replace(/,/g, ';'));

const publish = (own = state.own, ears = state.ears) => {
  state = { own, ears, version: state.version + 1 };
  listeners.forEach(l => l());
};

function ears(): Ears | null {
  const a = audio as typeof audio | null;
  if (!a?.greetRate || !a.greetPlay || !a.greetListen || !a.greetHeard || !a.greetStop) return null;
  return shared ??= shareEars({
    rate: () => a.greetRate!(), play: (pcm, rate) => a.greetPlay!(pcm, rate), listen: () => a.greetListen!(), heard: () => a.greetHeard!(), stop: () => a.greetStop!(),
    playAudible: a.greetPlayAudible ? (pcm, rate) => a.greetPlayAudible!(pcm, rate) : undefined,
    info: a.sessionInfo ? () => a.sessionInfo!() : undefined,
  });
}

async function build() {
  if (building || gaveUp || hello) return;
  building = true;
  note('setting up');
  try {
    if (!keys) { note('gave up', 'this build has no key module'); gaveUp = true; return; }
    const own = await keys.publicKey(); // makes the phone's key on first use; rejects where there is no secure hardware
    publish(own);
    const sound = ears();
    if (!sound || !engine.hushes().length) { note('gave up', sound ? 'this build has no app key' : 'this build has no sound for the greeting'); gaveUp = true; return; }
    let allowed = (await getRecordingPermissionsAsync()).granted;
    if (!allowed) allowed = (await requestRecordingPermissionsAsync()).granted;
    if (!allowed) { note('gave up', 'the microphone is not allowed'); gaveUp = true; return; }
    publish(own, sound);
    hello = new Hello({
      own, ears: sound, hushes: engine.hushes(), now: Date.now, random: Math.random,
      after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
      pause: () => new Promise<void>(done => setTimeout(done, 0)), // the screen is drawn between the small steps of reading the recording
      changed: () => publish(),
      note,
      // A build made for measuring greets in several bands and levels in turn, and keeps what it sent and heard (see lib/hello.ts).
      ...(statsEnabled ? { trial: TRIAL_TUNES, dump: keepHeard } : {}),
      failed: () => { gaveUp = true; hello = null; publish(); },
    });
  } catch (e) {
    note('gave up', `no key or an error: ${String((e as Error)?.message ?? e)}`);
    gaveUp = true;
  } finally {
    building = false;
  }
  sync();
}

function sync() {
  const want = users > 0 && holds === 0 && active;
  if (!want) hello?.stop();
  else if (hello) hello.start();
  else build();
}

AppState.addEventListener('change', s => { active = s === 'active'; sync(); });

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => state;

// The greeting while a screen is open: a way to read who is there, and whether a phone with a given key greeted. `own` is this phone's key and
// `ears` the sound side once the microphone may be used (the same one the greeting uses, shared with feedback), or null. `hold` stands it down, for a screen that is playing sound or video.
export function useHello(hold = false): { roster: () => Roster; greeted: (key: Uint8Array) => boolean; own: Uint8Array | null; ears: Ears | null } {
  const s = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => { users++; sync(); return () => { users--; sync(); }; }, []);
  useEffect(() => {
    if (!hold) return;
    holds++; sync();
    return () => { holds--; sync(); };
  }, [hold]);
  const roster = () => hello?.roster ?? emptyRoster(s.own);
  return { roster, greeted: key => isGreeted(roster(), key), own: s.own, ears: s.ears };
}
