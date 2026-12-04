import { sumSorted } from './engine';
import { pickAssetId } from './picks';
import type { SleeperTransaction } from '../sources/sleeper';

export interface TradePick { season: number; round: number; originalRosterId: number }
export interface TradeSide { rosterId: number; players: string[]; picks: TradePick[] }
export interface LeagueTrade { id: string; at: number; week: number; sides: TradeSide[] }

/** Completed trades only, newest first. Each side lists what that roster received. */
export function parseTrades(raw: SleeperTransaction[]): LeagueTrade[] {
  const out: LeagueTrade[] = [];
  for (const t of raw) {
    if (t.type !== 'trade' || t.status !== 'complete') continue;
    const ids = [...new Set(t.roster_ids ?? [])];
    const sides: TradeSide[] = ids.map((rid) => ({
      rosterId: rid,
      players: Object.entries(t.adds ?? {}).filter(([, to]) => to === rid).map(([p]) => p).sort(),
      picks: (t.draft_picks ?? [])
        .filter((p) => p.owner_id === rid)
        .map((p) => ({ season: Number(p.season), round: Number(p.round), originalRosterId: Number(p.roster_id) }))
        .sort((a, b) => a.season - b.season || a.round - b.round),
    }));
    if (sides.length < 2 || sides.every((s) => s.players.length === 0 && s.picks.length === 0)) continue;
    out.push({ id: t.transaction_id, at: t.created, week: t.leg, sides });
  }
  return out.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}

export interface SideValue { value: number; unknown: number }

/** Market value of what a side received, with a count of pieces that have no value (spent picks, unlisted players). */
export function sideValue(side: TradeSide, playerValue: Map<string, number>, pickValue: Map<string, number>): SideValue {
  const vals: number[] = [];
  let unknown = 0;
  for (const p of side.players) {
    const v = playerValue.get(p);
    if (v != null && v > 0) vals.push(v);
    else unknown++;
  }
  for (const k of side.picks) {
    const v = pickValue.get(pickAssetId(k.season, k.round, k.originalRosterId));
    if (v != null && v > 0) vals.push(v);
    else unknown++;
  }
  return { value: Math.round(sumSorted(vals)), unknown };
}

export interface Verdict {
  /** roster id of the side that comes out ahead by today's values, or null when it is about even */
  winner: number | null;
  /** how far ahead, percent of the larger side */
  marginPct: number;
}

/** Who is ahead by today's values. Within `evenPct` of each other counts as even. */
export function judgeTrade(values: Array<{ rosterId: number; value: number }>, evenPct = 5): Verdict {
  const sorted = [...values].sort((a, b) => b.value - a.value);
  const [top, next] = sorted;
  if (!top || !next || top.value <= 0) return { winner: null, marginPct: 0 };
  const margin = (100 * (top.value - next.value)) / top.value;
  return { winner: margin < evenPct ? null : top.rosterId, marginPct: Math.round(margin * 10) / 10 };
}
