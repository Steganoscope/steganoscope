// Plays received sound: from the piece that came first, while more arrives, skipping a piece that is
// late for as long as it lasts and then leaving its place silent, and round again once it is all here
// (lib/playorder.ts). Says where playback is and whether it is waiting for a piece.
// `paused` holds it while the code it comes from is out of view.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import audio from '../../modules/steganoscope-audio';
import { nextPiece, passOver } from '../lib/playorder.ts';
import { ScanLog } from '../lib/scanlog.ts';
import type { Item } from '../lib/receive.ts';

export function useSound(item: Item | null, muted: boolean, active: boolean, paused: boolean) {
  const [state, setState] = useState({ id: '', at: 0, waiting: false });
  const latest = useRef(item);
  latest.current = item;
  const held = useRef(paused);
  held.current = paused;
  const seeking = useRef<number | null>(null); // a piece to jump to, set by `seek`
  const seek = useCallback((piece: number) => { seeking.current = piece; }, []);
  const id = active && item?.header.mime.startsWith('audio/') ? item.id : null;

  useEffect(() => { audio.setMuted(muted); }, [muted]);
  useEffect(() => { audio.setPaused(paused); }, [paused]);

  useEffect(() => {
    if (!id) return;
    let queued: number | null = null, at = 0, waitingSince = 0, slotSince = 0; // the second is since the place being waited for began
    const tick = () => {
      const now = latest.current;
      if (now?.id !== id) return;
      if (seeking.current !== null) {
        const to = seeking.current;
        seeking.current = null;
        if (now.parts[to]) { audio.stop(); audio.play(now.parts[to]!, to); queued = to; at = to * now.header.height; setState({ id, at, waiting: false }); }
      }
      if (held.current) return;
      let playing = audio.status();
      if (playing.ahead < 1) {
        const next = nextPiece(queued, now);
        if (next !== null) {
          audio.play(now.parts[next]!, next);
          queued = next;
          playing = audio.status();
        }
      }
      if (playing.tag >= 0) at = Math.min(now.header.width, playing.tag * now.header.height + playing.ms);
      const waiting = playing.tag < 0;
      if (waiting && !waitingSince) waitingSince = Date.now();
      if (!waiting) slotSince = 0;
      else {
        if (!slotSince) slotSince = Date.now();
        // A piece that is late is waited for as long as it lasts; its place then goes by in silence.
        const gone = queued === null ? null : passOver(queued, now, Date.now() - slotSince, now.header.height);
        if (gone !== null) { queued = gone; slotSince = Date.now(); at = Math.min(now.header.width, (gone + 1) * now.header.height); }
      }
      if (!waiting && waitingSince) { ScanLog.note('wait', Date.now() - waitingSince); waitingSince = 0; } // for measuring the spinner
      setState({ id, at, waiting });
    };
    tick();
    const timer = setInterval(tick, 100);
    const away = AppState.addEventListener('change', s => audio.setPaused(s !== 'active' || held.current));
    return () => { clearInterval(timer); away.remove(); audio.stop(); };
  }, [id]);

  return { ...(state.id === id ? state : { id: '', at: 0, waiting: false }), seek };
}
