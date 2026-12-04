import { sumSorted } from './engine';
import type { Asset } from './types';

export type Aging = 'better' | 'worse' | 'steady' | 'unknown';

export interface HistoryRow {
  give_ids: string[];
  get_ids: string[];
  snapshot: { values: Record<string, number> } | null;
}

export interface HistoryEntry {
  thenGive: number;
  thenGet: number;
  nowGive: number | null;
  nowGet: number | null;
  /** Market gap (percent, positive = I received more) when the deal was saved and with today's values. */
  thenDeltaPct: number | null;
  nowDeltaPct: number | null;
  aging: Aging;
}

/** The deal is judged to have aged better or worse when the gap moves by this many points. */
export const AGING_THRESHOLD = 5;

const gap = (get: number, give: number) => (100 * (get - give)) / Math.max(get, give, 1);

/**
 * How an accepted trade looks today. Uses the values saved with the deal against current values of the same
 * assets wherever they ended up in the league. Unknown when the snapshot is missing or a player left every roster.
 */
export function historyEntry(row: HistoryRow, anyAsset: Map<string, Asset>): HistoryEntry {
  const snap = row.snapshot?.values ?? null;
  const then = (ids: string[]) => (snap && ids.every((x) => snap[x] != null) ? sumSorted(ids.map((x) => snap[x])) : null);
  const now = (ids: string[]) => (ids.every((x) => anyAsset.has(x)) ? sumSorted(ids.map((x) => anyAsset.get(x)!.value)) : null);
  const tg = then(row.give_ids);
  const tr = then(row.get_ids);
  const ng = now(row.give_ids);
  const nr = now(row.get_ids);
  const thenDeltaPct = tg != null && tr != null ? Math.round(gap(tr, tg) * 10) / 10 : null;
  const nowDeltaPct = ng != null && nr != null ? Math.round(gap(nr, ng) * 10) / 10 : null;
  let aging: Aging = 'unknown';
  if (thenDeltaPct != null && nowDeltaPct != null) {
    const d = nowDeltaPct - thenDeltaPct;
    aging = d >= AGING_THRESHOLD ? 'better' : d <= -AGING_THRESHOLD ? 'worse' : 'steady';
  }
  return { thenGive: Math.round(tg ?? 0), thenGet: Math.round(tr ?? 0), nowGive: ng == null ? null : Math.round(ng), nowGet: nr == null ? null : Math.round(nr), thenDeltaPct, nowDeltaPct, aging };
}
