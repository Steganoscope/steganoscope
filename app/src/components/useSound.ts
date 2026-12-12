// Plays received sound: from where the plainest rung came in, each second from the best rung that has arrived for it, while more arrives, in order: when the
// next piece is not there it waits, leaves a short hole out after a moment (lib/buffering.ts), and goes on once enough has built up (lib/buffering.ts) for it to keep ahead of
// what is still to come. Round again once it is all here (lib/playorder.ts). Says where playback is and whether it is
// waiting for a piece.
// `paused` holds it while the code it comes from is out of view.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import audio from '../../modules/steganoscope-audio';
import { Arrivals, enough, pastHole } from '../lib/buffering.ts';
import { nextPiece } from '../lib/playorder.ts';
import { soundView } from '../lib/soundrungs.ts';
import { ScanLog } from '../lib/scanlog.ts';
import { SendLog } from '../lib/sendlog.ts';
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
    let queued: number | null = null, at = 0, waitingSince = 0, played = 0, missingSince = 0; // `played`: pieces queued since the start
    const arrivals = new Arrivals();
    // A piece the player cannot play is left out and noted, never thrown: an error here would close the app.
    let unnoted = true; // the first piece is played, and how the phone's sound is set up then is noted, in a build made for measuring
    const put = (piece: Uint8Array, at: number) => {
      try {
        audio.play(piece, at);
        if (unnoted && SendLog.active) { unnoted = false; SendLog.note('session', 'playing', audio.sessionInfo?.() ?? ''); }
      } catch { ScanLog.note('unplayable', at); }
    };
    const tick = () => {
      const raw = latest.current;
      if (raw?.id !== id) return;
      const now = soundView(raw);  // a second of the clip at a time, from the best rung there is for it
      if (seeking.current !== null) {
        const to = seeking.current;
        seeking.current = null;
        if (now.parts[to]) { audio.stop(); put(now.parts[to]!, to); queued = to; played = 1; at = to * now.header.height; setState({ id, at, waiting: false }); }
      }
      if (held.current) return;
      arrivals.note(now.parts, Date.now());
      let playing = audio.status();
      if (playing.ahead < 1) {
        let next = nextPiece(queued, now);
        // A piece that does not come is waited for a moment, then a short hole is left out.
        if (next === null && queued !== null) {
          if (!missingSince) missingSince = Date.now();
          next = pastHole(now.parts, queued, Date.now() - missingSince);
        }
        if (next !== null) missingSince = 0;
        // Going on from a piece that is playing is always fine; starting, or starting again after running dry, waits for a lead.
        const dry = playing.tag < 0;
        if (next !== null && (!dry || enough(now.parts, next, Math.max(0, now.parts.length - played), arrivals.rate(Date.now()), now.header.height))) {
          put(now.parts[next]!, next);
          queued = next;
          played++;
          playing = audio.status();
        }
      }
      if (playing.tag >= 0) at = Math.min(now.header.width, playing.tag * now.header.height + playing.ms);
      const waiting = playing.tag < 0;
      if (waiting && !waitingSince) waitingSince = Date.now();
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
