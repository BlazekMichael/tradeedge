import { fetchText } from '../http';

const NFLVERSE = 'https://github.com/nflverse/nflverse-data/releases/download';
const FFOPP = 'https://github.com/ffverse/ffopportunity/releases/download/latest-data';
/**
 * nflverse's `ff_playerids` is DynastyProcess's db_playerids. It is not a nflverse-data release
 * asset (that path 404s); nflreadr::load_ff_playerids() reads this same file.
 */
export const PLAYER_IDS_URL =
  'https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv';

/** Weekly player stats (target_share, wopr, EPA, usage, fantasy_points_ppr...). Keyed by gsis `player_id`. */
export const fetchPlayerStatsCsv = (season: number) =>
  fetchText(`${NFLVERSE}/stats_player/stats_player_week_${season}.csv`, true);

/** ffopportunity expected fantasy points, one row per player-week. Keyed by gsis `player_id`. */
export const fetchEpWeeklyCsv = (season: number) => fetchText(`${FFOPP}/ep_weekly_${season}.csv`, true);

/** Snap counts, keyed by `pfr_player_id`. */
export const fetchSnapCountsCsv = (season: number) =>
  fetchText(`${NFLVERSE}/snap_counts/snap_counts_${season}.csv`, true);

/** The league schedule, every season in one file. */
export const fetchGamesCsv = () => fetchText(`${NFLVERSE}/schedules/games.csv`, true);

export const fetchPlayerIdsCsv = () => fetchText(PLAYER_IDS_URL);
