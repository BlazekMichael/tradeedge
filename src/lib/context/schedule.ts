import type { Row } from '../csv';

export interface GameRow { season: number; week: number; home_team: string; away_team: string; gameday: string | null }

/** Sleeper team codes that differ from nflverse's. */
const ALIAS: Record<string, string> = { LAR: 'LA', WSH: 'WAS', JAC: 'JAX', STL: 'LA', SD: 'LAC', OAK: 'LV' };
export const nflTeam = (t: string | null | undefined): string | null => (t ? (ALIAS[t.toUpperCase()] ?? t.toUpperCase()) : null);

/** Regular-season games of one season from nflverse games.csv. */
export function parseGames(rows: Row[], season: number): GameRow[] {
  return rows
    .filter((r) => Number(r.season) === season && (r.game_type ?? 'REG') === 'REG' && r.home_team && r.away_team && Number.isFinite(Number(r.week)))
    .map((r) => ({ season, week: Number(r.week), home_team: r.home_team, away_team: r.away_team, gameday: r.gameday || null }));
}

export interface Upcoming { week: number; opp: string; home: boolean; gameday: string | null }

/** A team's next `n` games on or after `fromDay` (YYYY-MM-DD). Bye weeks simply do not appear. */
export function upcomingGames(games: GameRow[], team: string | null, fromDay: string, n: number): Upcoming[] {
  const t = nflTeam(team);
  if (!t) return [];
  return games
    .filter((g) => (g.home_team === t || g.away_team === t) && g.gameday != null && g.gameday >= fromDay)
    .sort((a, b) => a.week - b.week)
    .slice(0, n)
    .map((g) => ({ week: g.week, opp: g.home_team === t ? g.away_team : g.home_team, home: g.home_team === t, gameday: g.gameday }));
}
