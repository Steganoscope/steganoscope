// Starts keeping the send log (lib/sendlog.ts) in Documents/sendlog.csv, for reading over the cable, in
// builds made for measuring. The file starts afresh each time the app is opened.
import { File, Paths } from 'expo-file-system';
import { statsEnabled } from './config.ts';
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
}
