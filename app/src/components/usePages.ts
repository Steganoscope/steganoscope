// The real pages of a received PDF, drawn by the phone's own renderer from the whole file, one page at a time: the one on screen and the
// one after it. Nothing is drawn until the file is whole and looks like a PDF within the size the renderer is given (lib/documents.ts);
// where there is no renderer (Android) or it refuses the file, there are no pages, and the pictures that came with the file stay.
import { File, Paths } from 'expo-file-system';
import { Skia, type SkImage } from '@shopify/react-native-skia';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import pages from '../../modules/steganoscope-pages';
import { canSave, fileBytes, looksLikePdf, PDF } from '../lib/documents.ts';
import type { Item } from '../lib/receive.ts';

const SIDE = 1024; // pixels on a page's longer side
let runs = 0;

export type Pages = { count: number; image: (page: number) => SkImage | null };

export function usePages(item: Item | null, page: number): Pages {
  const whole = !!item && item.header.mime === PDF && canSave(item);
  const [count, setCount] = useState(0);
  const [, changed] = useState(0);
  const state = useRef<{ source: File | null; drawn: Map<number, SkImage>; asked: Set<number>; run: number }>({ source: null, drawn: new Map(), asked: new Set(), run: 0 });
  const id = item?.id;

  useEffect(() => {
    const s = state.current, run = ++s.run;
    s.drawn = new Map(); s.asked = new Set(); setCount(0);
    if (!whole || !pages || Platform.OS !== 'ios') return;
    const bytes = fileBytes(item!);
    if (!bytes || !looksLikePdf(bytes)) return;
    const source = new File(Paths.cache, `received-${Date.now()}-${++runs}.pdf`);
    s.source = source;
    (async () => {
      try {
        source.create({ overwrite: true });
        source.write(bytes);
        const n = await pages.count(source.uri);
        if (s.run === run) setCount(n);
      } catch {
        if (s.run === run) setCount(0);
      }
    })();
    return () => { s.run++; try { if (source.exists) source.delete(); } catch {} s.source = null; };
  }, [whole, id]);

  useEffect(() => {
    const s = state.current, run = s.run, source = s.source;
    if (!pages || !source || !count) return;
    for (const p of [page, page + 1]) {
      if (p < 0 || p >= count || s.asked.has(p)) continue;
      s.asked.add(p);
      const out = new File(Paths.cache, `received-page-${Date.now()}-${++runs}.png`);
      (async () => {
        try {
          await pages.render(source.uri, p, SIDE, out.uri);
          const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(await out.bytes()));
          if (image && s.run === run) { s.drawn.set(p, image); changed(x => x + 1); }
        } catch {
          // a page that cannot be drawn keeps the picture that came with it
        } finally {
          try { if (out.exists) out.delete(); } catch {}
        }
      })();
    }
  }, [count, page, id]);

  return { count, image: p => state.current.drawn.get(p) ?? null };
}
