// A Release build for an iPhone, signed with a free Apple ID unless STEGANOSCOPE_IOS_PERSONAL_TEAM=0.
// Arguments go to `expo run:ios`; name the phone to skip the question: ... -- --device "My iPhone".
// It refuses to build without APP_KEYS, and checks that the built app has them compiled in and not
// readable as they are, because a build without them sends unsealed and says nothing. No key is ever
// printed.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkKeys } from './check-keys.mjs';
import { runUntilLogs } from './detach.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const fail = message => { console.error(`ios:device: ${message}`); process.exit(1); };

if (existsSync(join(app, '.env.local'))) process.loadEnvFile(join(app, '.env.local')); // the environment wins
if (!process.env.APP_KEYS?.trim()) fail('APP_KEYS is not set. Put it in app/.env.local (see docs/development.md).');

const env = { ...process.env, STEGANOSCOPE_IOS_PERSONAL_TEAM: process.env.STEGANOSCOPE_IOS_PERSONAL_TEAM ?? '1' };
const args = process.argv.slice(2);
if (!args.includes('--device') && !args.includes('-d')) args.push('--device');

const run = (...command) => spawnSync('npx', command, { cwd: app, env, stdio: 'inherit' }).status === 0;
const started = Date.now();
if (!run('expo', 'prebuild', '--platform', 'ios', '--clean')) process.exit(1); // clean: the project differs with the kind of Apple account
// Installing can work and opening fail (the phone does not trust the profile yet): check the keys anyway.
// Once the app is open, expo stays on its log stream for ever: let it go there, so the keys check and the next phone follow.
const ran = await runUntilLogs('npx', ['expo', 'run:ios', '--configuration', 'Release', ...args], {
  cwd: app, env, marker: 'Logs for your project will appear below', out: text => process.stdout.write(text), err: text => process.stderr.write(text),
});

const derived = join(homedir(), 'Library/Developer/Xcode/DerivedData');
const built = readdirSync(derived)
  .filter(name => name.startsWith('Steganoscope-'))
  .map(name => join(derived, name, 'Build/Products/Release-iphoneos/Steganoscope.app'))
  .filter(dir => existsSync(join(dir, 'Steganoscope')) && statSync(join(dir, 'Steganoscope')).mtimeMs >= started);
if (!built.length) fail('could not find the app just built, so its keys are unchecked.');
for (const dir of built) {
  const wrong = checkKeys(dir);
  if (wrong) fail(`${wrong} Do not use it.`);
}
console.log('ios:device: the built app has the keys compiled in.');
if (!ran) fail('the build did not finish cleanly (see above); if only opening the app failed, trust the developer profile on the phone and open it by hand.');
