import { cacheLife } from 'next/cache';
import { normalizeFormat } from '../format';
import { adminClient } from '../supabase/admin';
import type { LeagueFormat } from '../types';
import type { ExplorerRow } from './logic';

/**
 * Public, read-only loaders for the explorer. They use the service-role client on the server and
 * select only reference data (scores, formats, player names): nothing user-owned ever goes through here.
 * Cached for a few minutes: scores only change when a sync runs.
 */

export interface ScoredFormat {
  id: number;
  season: number;
  players: number;
  computedAt: string | null;
  format: LeagueFormat;
}

export async function loadScoredFormats(): Promise<ScoredFormat[]> {
  'use cache';
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const db = adminClient();
  const [sf, fm] = await Promise.all([
    db.from('scored_formats').select('format_id,season,players,computed_at'),
    db.from('scoring_formats').select('id,is_dynasty,num_qbs,num_teams,ppr,tep').order('id'),
  ]);
  if (sf.error) throw new Error(`scored_formats: ${sf.error.message}`);
  if (fm.error) throw new Error(`scoring_formats: ${fm.error.message}`);
  const byId = new Map((fm.data ?? []).map((f) => [f.id as number, f]));
  const newest = new Map<number, any>();
  for (const r of sf.data ?? []) {
    const cur = newest.get(r.format_id);
    if (!cur || r.season > cur.season) newest.set(r.format_id, r);
  }
  return [...newest.values()]
    .filter((r) => byId.has(r.format_id))
    .map((r) => ({
      id: r.format_id as number,
      season: r.season as number,
      players: r.players as number,
      computedAt: (r.computed_at as string | null) ?? null,
      format: normalizeFormat(byId.get(r.format_id) as any),
    }))
    .sort((a, b) => a.id - b.id);
}

const num = (v: unknown): number | null => (v == null ? null : Number(v));

export async function loadScores(formatId: number, season: number): Promise<ExplorerRow[]> {
  'use cache';
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const db = adminClient();
  const out: ExplorerRow[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await db
      .from('player_scores')
      .select(
        'sleeper_id,position,prod_pct,value_pct,value_gap,overperf_z,action_tag,quadrant,fc_value,fc_trend_30d,xfp_pg,fp_pg,games,flags,players(full_name,team,age,injury_status)',
      )
      .eq('format_id', formatId)
      .eq('season', season)
      .order('sleeper_id')
      .range(from, from + page - 1);
    if (error) throw new Error(`player_scores: ${error.message}`);
    for (const r of (data ?? []) as any[]) {
      const p = Array.isArray(r.players) ? r.players[0] : r.players;
      out.push({
        sleeper_id: r.sleeper_id,
        name: p?.full_name ?? `Player ${r.sleeper_id}`,
        position: r.position,
        team: p?.team ?? null,
        age: num(p?.age),
        injury: p?.injury_status ?? null,
        prod_pct: Number(r.prod_pct),
        value_pct: num(r.value_pct),
        value_gap: num(r.value_gap),
        overperf_z: num(r.overperf_z),
        action_tag: r.action_tag,
        quadrant: r.quadrant,
        fc_value: num(r.fc_value),
        fc_trend_30d: num(r.fc_trend_30d),
        xfp_pg: num(r.xfp_pg),
        fp_pg: num(r.fp_pg),
        games: num(r.games),
        flags: r.flags ?? [],
      });
    }
    if (!data || data.length < page) break;
  }
  return out;
}
