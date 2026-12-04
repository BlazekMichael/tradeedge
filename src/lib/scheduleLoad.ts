import { cacheLife } from 'next/cache';
import { pairingsFrom, type Pairing } from './outlook';
import { getLeague, getLeagueMatchups, getLeagueRosters, getState } from './sources/sleeper';

export interface LeagueSchedule {
  inSeason: boolean;
  week: number;
  playoffTeams: number;
  playoffStart: number;
  /** Remaining regular-season weeks, each a list of pairings. */
  schedule: Pairing[][];
  standings: Map<number, { wins: number; losses: number; ties: number }>;
}

/** Live standings and remaining pairings from Sleeper (public league data), cached for a few minutes. */
export async function loadSchedule(sleeperLeagueId: string): Promise<LeagueSchedule> {
  'use cache';
  cacheLife({ stale: 60, revalidate: 300, expire: 1800 });
  const [state, league, rosters] = await Promise.all([getState(), getLeague(sleeperLeagueId), getLeagueRosters(sleeperLeagueId)]);
  const playoffTeams = Number(league.settings?.playoff_teams ?? 6) || 6;
  const playoffStart = Number(league.settings?.playoff_week_start ?? 15) || 15;
  const inSeason = league.status === 'in_season' && state.season_type === 'regular';
  const week = Math.max(Number(state.week) || 1, 1);
  const standings = new Map((rosters ?? []).map((r) => [r.roster_id, { wins: r.settings?.wins ?? 0, losses: r.settings?.losses ?? 0, ties: r.settings?.ties ?? 0 }]));
  const schedule: Pairing[][] = [];
  if (inSeason) {
    const weeks: number[] = [];
    for (let w = week; w < playoffStart; w++) weeks.push(w);
    const rows = await Promise.all(weeks.map((w) => getLeagueMatchups(sleeperLeagueId, w).catch(() => null)));
    for (const r of rows) if (r) schedule.push(pairingsFrom(r));
  }
  return { inSeason, week, playoffTeams, playoffStart, schedule, standings };
}
