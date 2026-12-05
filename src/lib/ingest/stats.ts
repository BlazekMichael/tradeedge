import { parseCsv } from '../csv';
import { fetchEpWeeklyCsv, fetchGamesCsv, fetchPlayerStatsCsv, fetchSnapCountsCsv } from '../sources/nflverse';
import { defenseRatings } from '../context/defense';
import { parseGames } from '../context/schedule';
import { buildContext } from '../context/trend';
import { getState } from '../sources/sleeper';
import { seasonFromDate } from '../season';
import type { Db } from '../supabase/admin';
import { lastSuccessAt, logRun, selectAll, upsertChunks, type JobResult } from './db';
import { buildWeekRows } from './weekRows';
import { rollupSeason } from './rollup';

export const STATS_MIN_INTERVAL_MS = 6 * 24 * 60 * 60 * 1000; // weekly cadence

export async function resolveSeason(): Promise<number> {
  try {
    const s = await getState();
    const n = Number(s.season);
    if (Number.isInteger(n) && n > 2000) return n;
  } catch {
    /* Sleeper unreachable: fall through to the calendar */
  }
  return seasonFromDate(new Date());
}

export async function loadPfrToGsis(db: Db): Promise<Map<string, string>> {
  const rows = await selectAll<{ pfr_id: string; gsis_id: string }>(
    db,
    'players',
    'pfr_id,gsis_id',
    'sleeper_id',
    (q) => q.not('pfr_id', 'is', null).not('gsis_id', 'is', null),
  );
  return new Map(rows.map((r) => [r.pfr_id, r.gsis_id]));
}

/**
 * nflverse weekly stats + ffopportunity xFP + snap counts -> player_week_stats, then the
 * season / last-6-games rollup -> player_season_stats. Idempotent: reprocesses the whole season,
 * which also picks up the stat corrections nflverse publishes after each week.
 */
export async function ingestStats(
  db: Db,
  opts: { season?: number; force?: boolean } = {},
): Promise<JobResult> {
  if (!opts.force) {
    const last = await lastSuccessAt(db, 'nflverse_stats');
    if (last && Date.now() - last.getTime() < STATS_MIN_INTERVAL_MS) {
      return { status: 'skipped', detail: { reason: 'ran within the last 6 days', last: last.toISOString() } };
    }
  }
  const season = opts.season ?? (await resolveSeason());

  // The schedule is independent of stats and needed for strength of schedule; a failure here only warns.
  const scheduleWarnings: string[] = [];
  let gameRows = 0;
  try {
    const gamesCsv = await fetchGamesCsv();
    const games = gamesCsv ? parseGames(parseCsv(gamesCsv), season) : [];
    if (games.length === 0) scheduleWarnings.push(`no ${season} games in the schedule file`);
    else {
      await upsertChunks(db, 'nfl_games', games, 'season,week,home_team', 500);
      gameRows = games.length;
    }
  } catch (e) {
    scheduleWarnings.push(`schedule not updated: ${e instanceof Error ? e.message : String(e)}`);
  }

  const [statsCsv, epCsv, snapCsv] = await Promise.all([
    fetchPlayerStatsCsv(season),
    fetchEpWeeklyCsv(season),
    fetchSnapCountsCsv(season),
  ]);
  if (!statsCsv) return { status: 'skipped', detail: { reason: `no nflverse stats file for ${season} yet`, season } };
  if (!epCsv) throw new Error(`ffopportunity ep_weekly_${season}.csv not found; xFP is required for scoring`);

  const stats = parseCsv(statsCsv);
  const ep = parseCsv(epCsv);
  const snaps = snapCsv ? parseCsv(snapCsv) : [];
  const pfrToGsis = await loadPfrToGsis(db);

  const warnings: string[] = [];
  if (!snapCsv) warnings.push('snap_counts file missing: snap_pct will be null');
  else if (pfrToGsis.size === 0) warnings.push('no pfr_id mappings in players: run the id map sync first; snap_pct will be null');

  const weekRows = buildWeekRows({ season, stats, ep, snaps, pfrToGsis });
  if (weekRows.length === 0) throw new Error('Stats merge produced zero rows; refusing to write');
  const seasonRows = rollupSeason(weekRows);

  await upsertChunks(db, 'player_week_stats', weekRows, 'season,week,gsis_id', 1000);
  await upsertChunks(db, 'player_season_stats', seasonRows, 'season,gsis_id', 1000);
  const contextRows = buildContext(weekRows);
  const defenseRows = defenseRatings(weekRows);
  await upsertChunks(db, 'player_context', contextRows, 'season,gsis_id', 1000);
  await upsertChunks(db, 'defense_ratings', defenseRows, 'season,team,position', 500);

  const maxWeek = Math.max(...weekRows.map((r) => r.week));
  const epMaxWeek = Math.max(...ep.map((r) => Number(r.week)).filter(Number.isFinite));
  await logRun(db, 'ffopportunity', 'success', { season, rows: ep.length, max_week: epMaxWeek });

  const withXfp = weekRows.filter((r) => r.total_fantasy_points_exp != null).length;
  return {
    status: 'success',
    detail: {
      season,
      week_rows: weekRows.length,
      season_rows: seasonRows.length,
      max_week: maxWeek,
      xfp_coverage: Number((withXfp / weekRows.length).toFixed(3)),
      snap_coverage: Number((weekRows.filter((r) => r.snap_pct != null).length / weekRows.length).toFixed(3)),
      context_rows: contextRows.length,
      defense_rows: defenseRows.length,
      schedule_games: gameRows,
      warnings: [...warnings, ...scheduleWarnings],
    },
  };
}
