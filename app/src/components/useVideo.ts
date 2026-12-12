// Plays a received clip: a second at a time, each decoded on its own a little before it is wanted, its pictures shown in turn by the clock
// of lib/videoplay.ts and its sound queued after the sound before it. Says which picture is to be seen, where playback is and whether it is
// waiting for a second. `paused` holds it while the code it comes from is out of view or the person has paused it; muting is done by useSound.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AlphaType, ColorType, Skia, type SkImage } from '@shopify/react-native-skia';
import audio from '../../modules/steganoscope-audio';
import video from '../../modules/steganoscope-video';
import { nearestReady } from '../lib/playorder.ts';
import { ScanLog } from '../lib/scanlog.ts';
import { SendLog } from '../lib/sendlog.ts';
import { soundView } from '../lib/soundrungs.ts';
import type { Item } from '../lib/receive.ts';
import { parseGroup, type Group } from '../lib/videogroup.ts';
import { asBytes } from '../lib/videoparcel.ts';
import { decodeWindow, GROUP_MS, Player } from '../lib/videoplay.ts';
import { parseVideo } from '../lib/videorungs.ts';

export type Clip = { id: string; at: number; waiting: boolean; image: SkImage | null };
const NONE: Clip = { id: '', at: 0, waiting: false, image: null };
const AHEAD = 2;  // seconds decoded beyond the one on the screen

export function useVideo(item: Item | null, active: boolean, paused: boolean) {
  const [state, setState] = useState<Clip>(NONE);
  const latest = useRef(item);
  latest.current = item;
  const held = useRef(paused);
  held.current = paused;
  const jumpTo = useRef<number | null>(null);
  const seek = useCallback((piece: number) => { jumpTo.current = piece; }, []);
  const id = active && video && item?.header.mime.startsWith('video/') ? item.id : null;

  useEffect(() => {
    const first = latest.current;
    if (!id || !video || !first) return;
    const codec = video, rung = parseVideo(first.header.levels, first.header.segments)?.rungs[0];
    if (!rung) return;
    const { width, height } = rung;
    const player = new Player(rung.frames);
    const parsed = new Map<number, { part: Uint8Array; group: Group | null }>();
    const decoded = new Map<number, SkImage[] | 'pending'>();
    let shown: SkImage | null = null, queuedAudio = -1, dead = false;

    // The group in a second's bytes, parsed once. Null if it is not a group: that second then stays empty.
    const groupOf = (k: number, part: Uint8Array) => {
      const had = parsed.get(k);
      if (had && had.part === part) return had.group;
      const group = parseGroup(part);
      parsed.set(k, { part, group });
      return group;
    };
    const decode = (k: number, group: Group) => {
      if (decoded.has(k)) return;
      decoded.set(k, 'pending');
      codec.decode(group.sps, group.pps, group.frames, width, height).then(raw => {
        if (dead || decoded.get(k) !== 'pending') return;  // not wanted any more: let it go
        const images: SkImage[] = [];
        for (const r of raw) {
          const image = Skia.Image.MakeImage({ width, height, alphaType: AlphaType.Opaque, colorType: ColorType.BGRA_8888 }, Skia.Data.fromBytes(asBytes(r)), width * 4);
          if (image) images.push(image);
        }
        decoded.set(k, images);
      }).catch(() => { ScanLog.note('undecodable', k); if (!dead && decoded.get(k) === 'pending') decoded.set(k, []); });  // never thrown: it would close the app
    };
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
      const now = soundView(raw), t = Date.now();
      let s = player.tick(t, now, held.current);
      if (jumpTo.current !== null) {
        const to = nearestReady(now.parts, Math.min(now.parts.length - 1, jumpTo.current));
        jumpTo.current = null;
        if (to !== null) s = player.jump(to, t);
      }
      const n = now.parts.length, g = s.group;
      // Decode what is about to be wanted; let go of what is not.
      const want = decodeWindow(now.parts, g ?? Math.max(0, now.parts.findIndex(p => p)), AHEAD);
      for (const k of want) { const group = groupOf(k, now.parts[k]!); if (group) decode(k, group); else decoded.set(k, []); }
      for (const k of [...decoded.keys()]) if (!want.includes(k)) decoded.delete(k);
      if (g !== null) {
        const images = decoded.get(g);
        if (Array.isArray(images) && images.length) shown = images[Math.min(s.frame, images.length - 1)];
        // Its sound, when the second begins: started afresh if that is not what is playing already.
        if (s.entered !== null) {
          const group = groupOf(g, now.parts[g]!), playing = audio.status();
          if (playing.tag !== g) { audio.stop(); if (group?.audio.length) put(group.audio, g); }
          queuedAudio = g;
        } else if (!held.current && queuedAudio === g) {
          // The sound of the next second is queued before this one ends, so that it follows without a gap.
          const next = (g + 1) % n, part = now.parts[next];
          if (part && audio.status().ahead < 1) {
            const group = groupOf(next, part);
            if (group?.audio.length) put(group.audio, next);
            queuedAudio = next;
          }
        }
      }
      setState({ id, at: g === null ? 0 : g * GROUP_MS + s.frame * (GROUP_MS / rung.frames), waiting: s.waiting, image: shown });
    };
    tick();
    const timer = setInterval(tick, 40);
    const away = AppState.addEventListener('change', st => audio.setPaused(st !== 'active' || held.current));
    return () => { dead = true; clearInterval(timer); away.remove(); audio.stop(); };
  }, [id]);

  return { ...(state.id === id ? state : NONE), seek };
}
