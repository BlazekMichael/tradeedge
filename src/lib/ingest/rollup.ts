import { round } from '../csv';
import type { PlayerSeasonRow, PlayerWeekRow, Position } from '../types';

export const RECENT_GAMES = 6;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);
const present = (xs: Array<number | null>): number[] => xs.filter((x): x is number => x != null);

/** A game "counts" when the player had any usage; stat rows can exist for 0-touch cameos. */
const played = (r: PlayerWeekRow) => r.carries + r.targets + r.attempts > 0;

interface Metrics {
  xfp_pg: number | null;
  fp_pg: number | null;
  rec_exp_pg: number | null;
  rec_pg: number | null;
  epa_per_play: number | null;
  volume_share: number | null;
  wopr: number | null;
  rush_xfp_share: number | null;
  snap_pct: number | null;
}

/** EPA per play with position-specific denominators (QB: dropback, RB: carry, WR/TE: target). */
function epaPerPlay(rows: PlayerWeekRow[], pos: Position): number | null {
  let epa = 0;
  let plays = 0;
  for (const r of rows) {
    if (pos === 'QB') {
      epa += r.passing_epa ?? 0;
      plays += r.dropbacks;
    } else if (pos === 'RB') {
      epa += r.rushing_epa ?? 0;
      plays += r.carries;
    } else {
      epa += r.receiving_epa ?? 0;
      plays += r.targets;
    }
  }
  return plays > 0 ? epa / plays : null;
}

/** RB: half carry share + half target share. WR/TE: target share. QB: none. */
function volumeShare(rows: PlayerWeekRow[], pos: Position): number | null {
  if (pos === 'QB') return null;
  const vals = rows.map((r) =>
    pos === 'RB' ? 0.5 * (r.rush_share ?? 0) + 0.5 * (r.target_share ?? 0) : (r.target_share ?? 0),
  );
  return mean(vals);
}

function metrics(rows: PlayerWeekRow[], pos: Position): Metrics {
  const withExp = rows.filter((r) => r.total_fantasy_points_exp != null);
  const totalExp = sum(present(rows.map((r) => r.total_fantasy_points_exp)));
  const rushExp = sum(present(rows.map((r) => r.rush_fantasy_points_exp)));
  const withRecExp = rows.filter((r) => r.receptions_exp != null);
  return {
    xfp_pg: mean(present(withExp.map((r) => r.total_fantasy_points_exp))),
    fp_pg: mean(present(rows.map((r) => r.fantasy_points_ppr))),
    rec_exp_pg: mean(present(withRecExp.map((r) => r.receptions_exp))),
    rec_pg: mean(rows.map((r) => r.receptions)),
    epa_per_play: epaPerPlay(rows, pos),
    volume_share: volumeShare(rows, pos),
    wopr: mean(present(rows.map((r) => r.wopr))),
    rush_xfp_share: pos === 'QB' && totalExp > 0 ? rushExp / totalExp : null,
    snap_pct: mean(present(rows.map((r) => r.snap_pct))),
  };
}

/**
 * Roll weekly rows up to one row per player: season-long metrics and the same metrics over the
 * player's last `recentN` games played. Per-game numbers average over games that have data for
 * that metric (an unmatched ep row does not drag xFP/game toward 0). Rate stats (EPA/play) are
 * ratio-of-sums, not mean-of-weekly-means.
 */
export function rollupSeason(
  weekRows: PlayerWeekRow[],
  recentN = RECENT_GAMES,
): PlayerSeasonRow[] {
  if (weekRows.length === 0) return [];
  const asOfWeek = Math.max(...weekRows.map((r) => r.week));
  const season = weekRows[0].season;

  const byPlayer = new Map<string, PlayerWeekRow[]>();
  for (const r of weekRows) {
    const list = byPlayer.get(r.gsis_id);
    if (list) list.push(r);
    else byPlayer.set(r.gsis_id, [r]);
  }

  const out: PlayerSeasonRow[] = [];
  for (const [gsis, rows] of byPlayer) {
    const games = rows.filter(played).sort((a, b) => a.week - b.week);
    if (games.length === 0) continue;
    const position = games[games.length - 1].position;
    const recent = games.slice(-recentN);
    const s = metrics(games, position);
    const rc = metrics(recent, position);

    out.push({
      season,
      gsis_id: gsis,
      position,
      games: games.length,
      recent_games: recent.length,
      as_of_week: asOfWeek,
      xfp_pg: round(s.xfp_pg, 2),
      xfp_pg_recent: round(rc.xfp_pg, 2),
      fp_pg: round(s.fp_pg, 2),
      fp_pg_recent: round(rc.fp_pg, 2),
      rec_exp_pg: round(s.rec_exp_pg, 3),
      rec_exp_pg_recent: round(rc.rec_exp_pg, 3),
      rec_pg: round(s.rec_pg, 3),
      rec_pg_recent: round(rc.rec_pg, 3),
      epa_per_play: round(s.epa_per_play, 3),
      epa_per_play_recent: round(rc.epa_per_play, 3),
      volume_share: round(s.volume_share, 4),
      volume_share_recent: round(rc.volume_share, 4),
      wopr: round(s.wopr, 4),
      wopr_recent: round(rc.wopr, 4),
      rush_xfp_share: round(s.rush_xfp_share, 4),
      rush_xfp_share_recent: round(rc.rush_xfp_share, 4),
      snap_pct: round(s.snap_pct, 4),
      snap_pct_recent: round(rc.snap_pct, 4),
    });
  }
  return out;
}
