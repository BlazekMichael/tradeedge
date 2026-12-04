import { cacheLife } from 'next/cache';
import { getLeague, getLeagueTransactions, type SleeperTransaction } from '../sources/sleeper';
import type { Db } from '../supabase/admin';

const WEEKS = Array.from({ length: 19 }, (_, i) => i);

/**
 * Every transaction in a league's recent seasons straight from Sleeper: this season, then up to two
 * earlier ones through previous_league_id. Cached for a few minutes since it is public league data.
 */
export async function loadLeagueTransactions(sleeperLeagueId: string): Promise<SleeperTransaction[]> {
  'use cache';
  cacheLife({ stale: 60, revalidate: 600, expire: 3600 });
  const out: SleeperTransaction[] = [];
  let id: string | null = sleeperLeagueId;
  for (let season = 0; season < 3 && id; season++) {
    const weeks = await Promise.all(WEEKS.map((w) => getLeagueTransactions(id!, w).catch(() => null)));
    for (const w of weeks) if (w) out.push(...w);
    const lg: { previous_league_id?: string | null } | null = await getLeague(id).catch(() => null);
    id = lg?.previous_league_id && lg.previous_league_id !== '0' ? lg.previous_league_id : null;
  }
  return out;
}

export interface PlayerInfo { name: string; position: string | null; value: number | null }

/** Names and today's market value for any players, rostered or not. */
export async function loadPlayerInfo(db: Db, formatId: number | null, ids: string[]): Promise<Map<string, PlayerInfo>> {
  const out = new Map<string, PlayerInfo>();
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const [p, v] = await Promise.all([
      db.from('players').select('sleeper_id,full_name,position').in('sleeper_id', chunk),
      formatId == null ? Promise.resolve({ data: [], error: null }) : db.from('fc_values_latest').select('sleeper_id,value').eq('format_id', formatId).in('sleeper_id', chunk),
    ]);
    if (p.error) throw new Error(`players select: ${p.error.message}`);
    if (v.error) throw new Error(`fc_values_latest select: ${v.error.message}`);
    const val = new Map((v.data ?? []).map((r: any) => [r.sleeper_id as string, Number(r.value)]));
    for (const r of p.data ?? []) out.set(r.sleeper_id, { name: r.full_name, position: r.position, value: val.get(r.sleeper_id) ?? null });
  }
  return out;
}

/** Market values from the FantasyCalc snapshot closest before `at`, or null when history does not reach back that far. */
export async function loadValuesAt(db: Db, formatId: number, ids: string[], at: Date): Promise<Map<string, number> | null> {
  const snap = await db.from('fc_snapshots').select('id').eq('format_id', formatId).eq('complete', true).lte('fetched_at', at.toISOString()).order('fetched_at', { ascending: false }).limit(1);
  if (snap.error || !snap.data?.[0]) return null;
  const { data, error } = await db.from('fc_values').select('sleeper_id,value').eq('snapshot_id', snap.data[0].id).in('sleeper_id', ids);
  if (error) return null;
  return new Map((data ?? []).map((r: any) => [r.sleeper_id as string, Number(r.value)]));
}
