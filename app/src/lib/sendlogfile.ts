// Starts keeping the send log (lib/sendlog.ts) in Documents/sendlog.csv, for reading over the cable, in
// builds made for measuring. The file starts afresh each time the app is opened.
import { File, Paths } from 'expo-file-system';
import { statsEnabled } from './config.ts';
import { watchLag } from './lag.ts';
import { SendLog } from './sendlog.ts';

export function keepSendLog() {
  if (!statsEnabled || SendLog.active) return;
  const log = new SendLog();
  log.sink = text => {
    try {
      const f = new File(Paths.document, 'sendlog.csv');
      f.create({ overwrite: true });
      f.write(text);
    } catch {}
  };
  SendLog.active = log;
  // Every stretch the JavaScript thread was held up is a line, so that what was slow can be read next to what was going on.
  watchLag({ now: Date.now, after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); }, note: late => SendLog.note('stall', late) });
}
