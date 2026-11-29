import { scoreFormat, type FcValue, type PlayerInfo } from '../scoring/engine';
import { weightsFromRows, type WeightRow } from '../scoring/weights';
import type { PlayerSeasonRow, ScoringFormatRow } from '../types';
import type { Db } from '../supabase/admin';
import { selectAll, upsertChunks, type JobResult } from './db';
import { loadActiveFormats } from './fantasycalc';
import { resolveSeason } from './stats';

const SEASON_COLUMNS = [
  'season', 'gsis_id', 'position', 'games', 'recent_games', 'as_of_week',
  'xfp_pg', 'xfp_pg_recent', 'fp_pg', 'fp_pg_recent',
  'rec_exp_pg', 'rec_exp_pg_recent', 'rec_pg', 'rec_pg_recent',
  'epa_per_play', 'epa_per_play_recent', 'volume_share', 'volume_share_recent',
  'wopr', 'wopr_recent', 'rush_xfp_share', 'rush_xfp_share_recent',
  'snap_pct', 'snap_pct_recent',
].join(',');

const NUMERIC_FIELDS = SEASON_COLUMNS.split(',').filter((c) => !['gsis_id', 'position'].includes(c));

/** PostgREST returns numeric columns as strings in some configurations; normalise to numbers. */
function toSeasonRow(r: any): PlayerSeasonRow {
  const out: any = { ...r };
  for (const f of NUMERIC_FIELDS) out[f] = r[f] == null ? null : Number(r[f]);
  return out as PlayerSeasonRow;
}

export interface ScoreJobOpts {
  season?: number;
  formatId?: number;
  weightsVersion?: number;
}

/**
 * Recompute player_scores for every active format that has a complete FantasyCalc snapshot.
 * Pure database work: no external requests, so it is safe to run as often as needed.
 */
export async function ingestScores(db: Db, opts: ScoreJobOpts = {}): Promise<JobResult> {
  const season = opts.season ?? (await resolveSeason());

  const weightRows = await selectAll<WeightRow>(db, 'scoring_weights', 'version,position,metric,weight', [
    'version',
    'position',
    'metric',
  ]);
  const { version, weights } = weightsFromRows(weightRows, opts.weightsVersion);

  const seasonRows = (
    await selectAll<any>(db, 'player_season_stats', SEASON_COLUMNS, 'gsis_id', (q) => q.eq('season', season))
  ).map(toSeasonRow);
  if (seasonRows.length === 0) {
    return { status: 'skipped', detail: { reason: `no player_season_stats for ${season}; run the nflverse sync first`, season } };
  }

  const players = (
    await selectAll<any>(db, 'players', 'sleeper_id,gsis_id,position,age', 'sleeper_id', (q) =>
      q.not('gsis_id', 'is', null),
    )
  ).map((p): PlayerInfo => ({ ...p, age: p.age == null ? null : Number(p.age) }));

  let formats: ScoringFormatRow[] = await loadActiveFormats(db);
  if (opts.formatId != null) formats = formats.filter((f) => f.id === opts.formatId);

  const perFormat: Record<string, unknown>[] = [];
  const startedAt = new Date().toISOString();

  for (const f of formats) {
    const fcRows = await selectAll<any>(
      db,
      'fc_values_latest',
      'sleeper_id,position,value,trend_30_day,maybe_age',
      'sleeper_id',
      (q) => q.eq('format_id', f.id).eq('is_pick', false),
    );
    if (fcRows.length === 0) {
      perFormat.push({ format_id: f.id, skipped: 'no complete FantasyCalc snapshot yet' });
      continue;
    }
    const fcValues: FcValue[] = fcRows.map((r) => ({
      sleeper_id: r.sleeper_id,
      position: r.position,
      value: Number(r.value),
      trend_30_day: r.trend_30_day == null ? null : Number(r.trend_30_day),
      maybe_age: r.maybe_age == null ? null : Number(r.maybe_age),
    }));

    const rows = scoreFormat({
      formatId: f.id,
      format: f,
      season,
      weightsVersion: version,
      weights,
      seasonRows,
      players,
      fcValues,
    });
    if (rows.length === 0) {
      perFormat.push({ format_id: f.id, skipped: 'no scoreable players' });
      continue;
    }

    const stamped = rows.map((r) => ({ ...r, computed_at: new Date().toISOString() }));
    await upsertChunks(db, 'player_scores', stamped, 'format_id,season,sleeper_id');

    // Drop rows from earlier runs that no longer qualify (injury, trade, changed pool).
    const { error } = await db
      .from('player_scores')
      .delete()
      .eq('format_id', f.id)
      .eq('season', season)
      .lt('computed_at', startedAt);
    if (error) throw new Error(`player_scores cleanup: ${error.message}`);

    const tags: Record<string, number> = {};
    for (const r of rows) if (r.action_tag) tags[r.action_tag] = (tags[r.action_tag] ?? 0) + 1;
    perFormat.push({ format_id: f.id, scored: rows.length, tags });
  }

  const scoredAny = perFormat.some((p) => 'scored' in p);
  return {
    status: scoredAny ? 'success' : 'skipped',
    detail: { season, weights_version: version, formats: perFormat },
  };
}
