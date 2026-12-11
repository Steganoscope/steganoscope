// Runs a command that, once it is up, stays attached to a log stream and never ends by itself (as
// `expo run:ios` does after it has opened the app). When the marker line is printed it waits a moment,
// stops the command and its children, and counts that as success. A command that ends first succeeds
// or fails by its exit code.
import { spawn } from 'node:child_process';

export const runUntilLogs = (command, args, { cwd, env, out, err, marker, grace = 3000 }) =>
  new Promise(resolve => {
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ['inherit', 'pipe', 'pipe'] });
    let tail = '', seen = false, timer;
    const stop = () => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ } };
    const watch = (pass, data) => {
      const text = data.toString();
      pass(text);
      if (seen) return;
      tail = (tail + text).slice(-(marker.length + text.length));
      if (tail.includes(marker)) {
        seen = true;
        timer = setTimeout(() => { stop(); resolve(true); }, grace);
      }
    };
    child.stdout.on('data', data => watch(out, data));
    child.stderr.on('data', data => watch(err, data));
    child.on('error', () => { clearTimeout(timer); resolve(false); });
    child.on('close', code => { clearTimeout(timer); resolve(code === 0); });
    process.once('exit', stop);
  });
