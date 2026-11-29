import { fetchJson } from '../http';
import { fantasyCalcQuery } from '../format';
import type { LeagueFormat } from '../types';

export const FC_ENDPOINT = 'https://api.fantasycalc.com/values/current';

export interface FcRow {
  sleeper_id: string; // players: Sleeper id. picks: "pick:<fantasycalc id>"
  player_name: string;
  position: string | null;
  value: number;
  overall_rank: number | null;
  position_rank: number | null;
  trend_30_day: number | null;
  redraft_value: number | null;
  maybe_age: number | null;
  is_pick: boolean;
}

export async function fetchFantasyCalc(f: LeagueFormat): Promise<unknown> {
  return fetchJson(`${FC_ENDPOINT}?${fantasyCalcQuery(f).toString()}`);
}

const toNum = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const toInt = (v: unknown): number | null => {
  const n = toNum(v);
  return n == null ? null : Math.round(n);
};

/**
 * Parse a /values/current response. The documented shape is a top-level array of
 * { player: { id, name, sleeperId, position, maybeAge, ... }, value, overallRank, positionRank,
 *   trend30Day, redraftValue, ... }. Wrapped shapes ({players:[...]}) are tolerated.
 * Rows with no Sleeper id (and that are not draft picks) cannot be joined and are counted as skipped.
 */
export function parseFantasyCalc(json: unknown): { rows: FcRow[]; skipped: number } {
  const wrapped = json as { players?: unknown; data?: { players?: unknown } } | null;
  const items = Array.isArray(json) ? json : (wrapped?.players ?? wrapped?.data?.players);
  if (!Array.isArray(items)) throw new Error('Unexpected FantasyCalc response shape');

  const seen = new Set<string>();
  const rows: FcRow[] = [];
  let skipped = 0;

  for (const item of items as Array<Record<string, any>>) {
    const p = item?.player;
    const value = toInt(item?.value);
    if (!p || value == null) {
      skipped++;
      continue;
    }
    const position = typeof p.position === 'string' ? p.position.toUpperCase() : null;
    const is_pick = position === 'PICK';
    const sleeperId = p.sleeperId != null && p.sleeperId !== '' ? String(p.sleeperId) : null;
    const key = is_pick ? `pick:${p.id ?? p.name}` : sleeperId;
    if (!key || seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    rows.push({
      sleeper_id: key,
      player_name: String(p.name ?? key),
      position,
      value,
      overall_rank: toInt(item.overallRank),
      position_rank: toInt(item.positionRank),
      trend_30_day: toInt(item.trend30Day),
      redraft_value: toInt(item.redraftValue),
      maybe_age: toNum(p.maybeAge),
      is_pick,
    });
  }
  return { rows, skipped };
}
