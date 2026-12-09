// Plays received sound: from the piece that came first, while more arrives, and round again once it
// is all here (lib/playorder.ts). Says where playback is and whether it is waiting for a piece.
// `paused` holds it while the code it comes from is out of view.
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import audio from '../../modules/steganoscope-audio';
import { nextPiece } from '../lib/playorder.ts';
import type { Item } from '../lib/receive.ts';

export function useSound(item: Item | null, muted: boolean, active: boolean, paused: boolean) {
  const [state, setState] = useState({ id: '', at: 0, waiting: false });
  const latest = useRef(item);
  latest.current = item;
  const held = useRef(paused);
  held.current = paused;
  const id = active && item?.header.mime.startsWith('audio/') ? item.id : null;

  useEffect(() => { audio.setMuted(muted); }, [muted]);
  useEffect(() => { audio.setPaused(paused); }, [paused]);

  useEffect(() => {
    if (!id) return;
    let queued: number | null = null, at = 0;
    const tick = () => {
      const now = latest.current;
      if (now?.id !== id || held.current) return;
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
      setState({ id, at, waiting: playing.tag < 0 });
    };
    tick();
    const timer = setInterval(tick, 100);
    const away = AppState.addEventListener('change', s => audio.setPaused(s !== 'active' || held.current));
    return () => { clearInterval(timer); away.remove(); audio.stop(); };
  }, [id]);

  return state.id === id ? state : { id: '', at: 0, waiting: false };
}
