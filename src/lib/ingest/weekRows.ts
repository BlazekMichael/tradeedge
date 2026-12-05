import { num, round, type Row } from '../csv';
import type { PlayerWeekRow, Position } from '../types';

const POSITIONS = new Set<string>(['QB', 'RB', 'WR', 'TE']);

export interface WeekInputs {
  season: number;
  /** nflverse stats_player_week rows */
  stats: Row[];
  /** ffopportunity ep_weekly rows */
  ep: Row[];
  /** nflverse snap_counts rows */
  snaps: Row[];
  /** PFR id -> gsis id (snap counts are keyed by PFR id) */
  pfrToGsis: Map<string, string>;
}

/**
 * Merge nflverse usage/EPA, ffopportunity xFP and snap shares into one row per player-week.
 * nflverse stats is the spine: only players with a stats row appear. Missing ep/snap data
 * becomes null (never 0) so rollups can tell "no data" from "zero".
 */
export function buildWeekRows(i: WeekInputs): PlayerWeekRow[] {
  const reg = i.stats.filter((r) => (r.season_type ?? 'REG') === 'REG');

  // carries / team carries needs team totals across every position (QB scrambles count).
  const teamCarries = new Map<string, number>();
  for (const r of reg) {
    const k = `${r.team}|${r.week}`;
    teamCarries.set(k, (teamCarries.get(k) ?? 0) + (num(r.carries) ?? 0));
  }

  const ep = new Map<string, Row>();
  for (const r of i.ep) ep.set(`${r.week}|${r.player_id}`, r);

  const snaps = new Map<string, { pct: number | null; snaps: number | null }>();
  for (const r of i.snaps) {
    if (r.game_type && r.game_type !== 'REG') continue;
    const gsis = i.pfrToGsis.get(r.pfr_player_id);
    if (!gsis) continue;
    const key = `${r.week}|${gsis}`;
    const pct = num(r.offense_pct);
    const n = num(r.offense_snaps);
    const prev = snaps.get(key);
    // a traded player can have two rows in a week: keep the larger share
    if (!prev || (pct ?? -1) > (prev.pct ?? -1)) snaps.set(key, { pct, snaps: n });
  }

  const out: PlayerWeekRow[] = [];
  for (const r of reg) {
    const position = r.position;
    const gsis = r.player_id;
    const week = num(r.week);
    if (!gsis || week == null || !POSITIONS.has(position)) continue;

    const carries = num(r.carries) ?? 0;
    const attempts = num(r.attempts) ?? 0;
    const sacks = num(r.sacks_suffered) ?? 0;
    const e = ep.get(`${week}|${gsis}`);
    const s = snaps.get(`${week}|${gsis}`);
    const teamTotal = teamCarries.get(`${r.team}|${r.week}`) ?? 0;

    out.push({
      season: i.season,
      week,
      gsis_id: gsis,
      team: r.team || null,
      opponent_team: r.opponent_team || null,
      position: position as Position,
      targets: num(r.targets) ?? 0,
      carries,
      receptions: num(r.receptions) ?? 0,
      attempts,
      dropbacks: attempts + sacks,
      target_share: round(num(r.target_share), 4),
      air_yards_share: round(num(r.air_yards_share), 4),
      wopr: round(num(r.wopr), 4),
      rush_share: teamTotal > 0 ? round(carries / teamTotal, 4) : null,
      snap_pct: round(s?.pct ?? null, 4),
      offense_snaps: s?.snaps ?? null,
      passing_epa: round(num(r.passing_epa), 3),
      rushing_epa: round(num(r.rushing_epa), 3),
      receiving_epa: round(num(r.receiving_epa), 3),
      fantasy_points_ppr: round(num(r.fantasy_points_ppr), 2),
      total_fantasy_points_exp: round(e ? num(e.total_fantasy_points_exp) : null, 2),
      pass_fantasy_points_exp: round(e ? num(e.pass_fantasy_points_exp) : null, 2),
      rush_fantasy_points_exp: round(e ? num(e.rush_fantasy_points_exp) : null, 2),
      rec_fantasy_points_exp: round(e ? num(e.rec_fantasy_points_exp) : null, 2),
      receptions_exp: round(e ? num(e.receptions_exp) : null, 3),
    });
  }
  return out;
}
