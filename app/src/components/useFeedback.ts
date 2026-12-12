// Feedback by sound, on the two screens (lib/link.ts has the rules and the sound; this only gives them the screen's things). A broadcasting
// phone listens for reading phones and moves its sliders and its order of pieces by what they say; a reading phone binds itself to the broadcast
// in front of its camera and says how it is going. Both use the microphone session the greeting uses (useHello) and need it to be allowed.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Adapt, type Axis } from '../lib/adapt.ts';
import { engine, type Sender } from '../lib/engine.ts';
import { fingerprintOf } from '../lib/fingerprint.ts';
import { greetedBy } from '../lib/greeters.ts';
import { ReaderLink, SenderLink, type LinkKind } from '../lib/link.ts';
import { Reader } from '../lib/reader.ts';
import type { Recent } from '../lib/recent.ts';
import type { Item } from '../lib/receive.ts';
import { Scans } from '../lib/scans.ts';
import { SendLog } from '../lib/sendlog.ts';
import type { useHello } from './useHello.ts';

type Hello = ReturnType<typeof useHello>;

// What was just said, and by which phone (its nickname) when it is known: for the screen to show.
export type Say = { kind: LinkKind | string; alias: Uint8Array | null; at: number };

const MAX_FIRST = 4096; // pieces named to the sender at once (native/cpp/HybridTransfer.cpp)
// What feedback does, in the send log of a build made for measuring (a line is `link`, what, and its detail, without commas).
const note = (what: string, detail = '') => SendLog.note('link', what, detail.replace(/,/g, ';'));
const after = (ms: number, fn: () => void) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); };

type Sending = {
  sender: Sender | undefined;
  recent: Recent; // the codes the screen showed
  still: boolean; // all there is is one code: nothing to adjust
  pieces: number; // segments in the broadcast
  loop: number; // seconds one loop takes
  speed: number; // the notches the sliders are at
  density: number;
  levels(speed: number, density: number): void; // the sliders are to move to these
  hello: Hello;
};

export function useSending(o: Sending): { say: Say | null; setUser(axis: Axis, notch: number): void } {
  const [say, setSay] = useState<Say | null>(null);
  const latest = useRef(o);
  latest.current = o;
  const adapt = useRef<Adapt | null>(null);
  const { sender, still, hello } = o;
  useEffect(() => {
    const now = latest.current, transfer = now.recent.transfer(), air = engine.air();
    if (!sender || still || !hello.ears || !transfer || !air.keys || now.pieces < 1) {
      if (sender) note('sender idle', [still && 'one code only', !hello.ears && 'no microphone', !transfer && 'no code shown yet', !air.keys && 'no app key', now.pieces < 1 && 'no pieces'].filter(Boolean).join(' and '));
      return;
    }
    note('sender listening');
    const a = new Adapt({
      transfer, pieces: now.pieces, loop: now.loop,
      greeted: alias => greetedBy(latest.current.hello.roster(), alias),
      shown: low => latest.current.recent.has(low, Date.now()),
      speed: { set: now.speed, min: 0 }, density: { set: now.density, min: 0 },
    });
    adapt.current = a;
    const link = new SenderLink({
      ears: hello.ears, air, adapt: a, now: Date.now, after,
      levels: (s, d) => latest.current.levels(s, d),
      order: (first, replay) => {
        const list: number[] = [];
        for (const r of first) for (let i = 0; i < r.length && list.length < MAX_FIRST; i++) list.push(r.start + i);
        for (const share of replay) for (let i = 0, n = Math.floor((share * latest.current.pieces) / 256); i < n && list.length < MAX_FIRST; i++) list.push(i);
        if (list.length) sender.prefer(list);
      },
      event: e => setSay({ kind: e.kind, alias: e.alias, at: Date.now() }),
      failed: why => note('sender stopped', why),
      note,
    });
    link.start();
    return () => { link.stop(); adapt.current = null; };
  }, [sender, still, hello.ears]);
  // The user moved a slider: that is what is asked for from now on.
  const setUser = useCallback((axis: Axis, notch: number) => adapt.current?.setUser(axis, notch), []);
  return { say, setUser };
}

type Reading = { item: Item | null; hold: boolean; hello: Hello };

// `scan` is for every string the camera reads.
export function useReading(o: Reading): { scan(raw: string): void; say: Say | null } {
  const [say, setSay] = useState<Say | null>(null);
  const latest = useRef(o);
  latest.current = o;
  const scans = useRef<Scans | null>(null);
  const { hold, hello } = o, id = o.item?.id;
  useEffect(() => {
    const air = engine.air();
    if (!id || hold || !hello.ears || !hello.own || !air.keys) {
      if (id) note('reader idle', [hold && 'sound is playing', !hello.ears && 'no microphone', !hello.own && 'no key of its own', !air.keys && 'no app key'].filter(Boolean).join(' and '));
      return;
    }
    const reader = new Reader(), s = new Scans(reader, id), transfer = s.transfer();
    if (!transfer) { note('reader idle', 'no broadcast id'); return; }
    scans.current = s;
    note('reader listening');
    const link = new ReaderLink({
      ears: hello.ears, air, reader, now: Date.now, after, random: Math.random,
      transfer, alias: fingerprintOf(hello.own).slice(0, 2),
      fresh: () => s.fresh(Date.now()),
      started: () => { const it = latest.current.item; return it ? s.started(it) : 0; },
      event: kind => setSay({ kind, alias: null, at: Date.now() }),
      failed: why => note('reader stopped', why),
      note,
    });
    const progress = setInterval(() => {
      const it = latest.current.item;
      if (it && it.id === id) reader.progress(Date.now(), it.parts.map(Boolean), it.latest);
    }, 1000);
    link.start();
    return () => { clearInterval(progress); link.stop(); scans.current = null; };
  }, [id, hold, hello.ears, hello.own]);
  const scan = useCallback((raw: string) => scans.current?.scan(raw, Date.now()), []);
  return { scan, say };
}
