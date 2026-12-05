export type Position = 'QB' | 'RB' | 'WR' | 'TE';
export const SKILL_POSITIONS: readonly Position[] = ['QB', 'RB', 'WR', 'TE'];

export type TepLevel = 'none' | 'te+' | 'te++';

/** The parameter combination FantasyCalc is queried with (and scoring_formats stores). */
export interface LeagueFormat {
  is_dynasty: boolean;
  num_qbs: 1 | 2;
  num_teams: 8 | 10 | 12 | 14;
  ppr: 0 | 0.5 | 1;
  tep: TepLevel;
}

export interface ScoringFormatRow extends LeagueFormat {
  id: number;
}

/** One row of public.player_week_stats. */
export interface PlayerWeekRow {
  season: number;
  week: number;
  gsis_id: string;
  team: string | null;
  opponent_team?: string | null;
  position: Position;
  targets: number;
  carries: number;
  receptions: number;
  attempts: number;
  dropbacks: number;
  target_share: number | null;
  air_yards_share: number | null;
  wopr: number | null;
  rush_share: number | null;
  snap_pct: number | null;
  offense_snaps: number | null;
  passing_epa: number | null;
  rushing_epa: number | null;
  receiving_epa: number | null;
  fantasy_points_ppr: number | null;
  total_fantasy_points_exp: number | null;
  pass_fantasy_points_exp: number | null;
  rush_fantasy_points_exp: number | null;
  rec_fantasy_points_exp: number | null;
  receptions_exp: number | null;
}

/** One row of public.player_season_stats. */
export interface PlayerSeasonRow {
  season: number;
  gsis_id: string;
  position: Position;
  games: number;
  recent_games: number;
  as_of_week: number;
  xfp_pg: number | null;
  xfp_pg_recent: number | null;
  fp_pg: number | null;
  fp_pg_recent: number | null;
  rec_exp_pg: number | null;
  rec_exp_pg_recent: number | null;
  rec_pg: number | null;
  rec_pg_recent: number | null;
  epa_per_play: number | null;
  epa_per_play_recent: number | null;
  volume_share: number | null;
  volume_share_recent: number | null;
  wopr: number | null;
  wopr_recent: number | null;
  rush_xfp_share: number | null;
  rush_xfp_share_recent: number | null;
  snap_pct: number | null;
  snap_pct_recent: number | null;
}
