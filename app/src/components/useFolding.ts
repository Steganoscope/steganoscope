// The folds of a received text that is whole: which are closed (opened to the first level, the way down from there one tap at a time),
// the text as it is shown with them, and what a tap and the button do. A text still arriving, or in pieces with gaps, is not folded.
import { useCallback, useMemo, useState } from 'react';
import { drawerOf } from '../lib/detect.ts';
import { defaultClosed, foldable, foldsOf, toggleAll, view, type Fold, type View } from '../lib/fold.ts';
import type { Span } from '../lib/markup.ts';
import { complete, type Item } from '../lib/receive.ts';

export type Folding = { folds: Fold[]; closed: ReadonlySet<number>; shown: View; toggle: (line: number) => void; all: () => void; folded: boolean };

export function useFolding(item: Item, spans: Span[] | null): Folding | null {
  const drawer = drawerOf(item.header.mime), whole = complete(item) && !!spans && !spans.some(s => s.gap !== undefined);
  const folds = useMemo(() => (whole && foldable(drawer) ? foldsOf(spans!, drawer) : []), [whole, spans, drawer]);
  const first = useMemo(() => defaultClosed(folds), [folds]);
  const [chosen, setChosen] = useState<{ id: string; closed: Set<number> } | null>(null);
  const closed: ReadonlySet<number> = chosen && chosen.id === item.id ? chosen.closed : first;
  const shown = useMemo(() => (folds.length ? view(spans!, folds, closed) : null), [folds, spans, closed]);
  const toggle = useCallback((line: number) => {
    if (!folds.some(f => f.start === line)) return;
    const next = new Set(closed);
    if (!next.delete(line)) next.add(line);
    setChosen({ id: item.id, closed: next });
  }, [folds, closed, item.id]);
  const all = useCallback(() => setChosen({ id: item.id, closed: toggleAll(folds, closed) }), [folds, closed, item.id]);
  if (!shown) return null;
  return { folds, closed, shown, toggle, all, folded: toggleAll(folds, closed).size === 0 };
}
