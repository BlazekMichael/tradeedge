import { cacheLife } from 'next/cache';
import { adminClient } from '../supabase/admin';
import { dailySeries, type ValuePoint, type WeekRow } from './series';

const num = (v: unknown): number | null => (v == null ? null : Number(v));

export interface PlayerProfile {
  id: string;
  name: string;
  position: string | null;
  team: string | null;
  age: number | null;
  yearsExp: number | null;
  injury: string | null;
  gsisId: string | null;
  score: {
    season: number; tag: string | null; prodPct: number | null; valuePct: number | null; gap: number | null;
    fcValue: number | null; trend30: number | null; xfpPg: number | null; fpPg: number | null; games: number | null; flags: string[];
  } | null;
  history: ValuePoint[];
  weeks: WeekRow[];
  weeksSeason: number | null;
}

/** Public reference data for one player in one scoring format. Null when the player does not exist. */
export async function loadPlayerProfile(id: string, formatId: number, season: number): Promise<PlayerProfile | null> {
  'use cache';
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const db = adminClient();
  const { data: p, error } = await db
    .from('players')
    .select('sleeper_id,full_name,position,team,age,years_exp,injury_status,gsis_id')
    .eq('sleeper_id', id)
    .maybeSingle();
  if (error) throw new Error(`players: ${error.message}`);
  if (!p) return null;

  const [sc, hist] = await Promise.all([
    db.from('player_scores')
      .select('season,action_tag,prod_pct,value_pct,value_gap,fc_value,fc_trend_30d,xfp_pg,fp_pg,games,flags')
      .eq('format_id', formatId).eq('sleeper_id', id).order('season', { ascending: false }).limit(1),
    db.from('fc_values')
      .select('value,fc_snapshots!inner(fetched_at,format_id)')
      .eq('sleeper_id', id).eq('fc_snapshots.format_id', formatId)
      .order('snapshot_id', { ascending: false }).limit(400),
  ]);
  if (sc.error) throw new Error(`player_scores: ${sc.error.message}`);
  if (hist.error) throw new Error(`fc_values: ${hist.error.message}`);

  const history = dailySeries(
    ((hist.data ?? []) as any[]).map((r) => {
      const s = Array.isArray(r.fc_snapshots) ? r.fc_snapshots[0] : r.fc_snapshots;
      return { at: s.fetched_at as string, value: Number(r.value) };
    }),
  );

  let weeks: WeekRow[] = [];
  let weeksSeason: number | null = null;
  if (p.gsis_id) {
    const w = await db
      .from('player_week_stats')
      .select('season,week,fantasy_points_ppr,total_fantasy_points_exp,targets,carries,snap_pct')
      .eq('gsis_id', p.gsis_id).order('season', { ascending: false }).order('week', { ascending: false }).limit(20);
    if (w.error) throw new Error(`player_week_stats: ${w.error.message}`);
    const rows = (w.data ?? []) as any[];
    weeksSeason = rows.length ? Number(rows[0].season) : null;
    weeks = rows
      .filter((r) => Number(r.season) === weeksSeason)
      .map((r) => ({ week: Number(r.week), fp: num(r.fantasy_points_ppr), xfp: num(r.total_fantasy_points_exp), targets: num(r.targets), carries: num(r.carries), snapPct: num(r.snap_pct) }))
      .sort((a, b) => a.week - b.week);
  }

  const s = sc.data?.[0];
  return {
    id,
    name: p.full_name,
    position: p.position,
    team: p.team,
    age: num(p.age),
    yearsExp: num(p.years_exp),
    injury: p.injury_status,
    gsisId: p.gsis_id,
    score: s ? {
      season: Number(s.season), tag: s.action_tag, prodPct: num(s.prod_pct), valuePct: num(s.value_pct), gap: num(s.value_gap),
      fcValue: num(s.fc_value), trend30: num(s.fc_trend_30d), xfpPg: num(s.xfp_pg), fpPg: num(s.fp_pg), games: num(s.games), flags: s.flags ?? [],
    } : null,
    history,
    weeks,
    weeksSeason,
  };
}
