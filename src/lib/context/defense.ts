import type { PlayerWeekRow } from '../types';

export interface DefenseRow { season: number; team: string; position: string; games: number; fp_allowed_pg: number; ratio: number }

/** Early-season ratios are noisy: pull them toward 1.0 until a defense has about this many games of evidence. */
export const DEFENSE_SHRINK_GAMES = 4;

/**
 * Fantasy points each defense allows per game to each position, relative to the league average.
 * ratio above 1 = a soft matchup for that position, below 1 = a tough one.
 */
export function defenseRatings(weekRows: PlayerWeekRow[]): DefenseRow[] {
  const POS = new Set(['QB', 'RB', 'WR', 'TE']);
  const perGame = new Map<string, number>(); // team|position|week -> points allowed
  for (const r of weekRows) {
    if (!r.opponent_team || !POS.has(r.position) || r.fantasy_points_ppr == null) continue;
    const k = `${r.opponent_team}|${r.position}|${r.week}`;
    perGame.set(k, (perGame.get(k) ?? 0) + r.fantasy_points_ppr);
  }
  const agg = new Map<string, { sum: number; n: number }>();
  for (const [k, v] of perGame) {
    const [team, pos] = k.split('|');
    const a = agg.get(`${team}|${pos}`) ?? { sum: 0, n: 0 };
    a.sum += v;
    a.n += 1;
    agg.set(`${team}|${pos}`, a);
  }
  const season = weekRows[0]?.season ?? 0;
  const avgByPos = new Map<string, number[]>();
  for (const [k, a] of agg) {
    const pos = k.split('|')[1];
    avgByPos.set(pos, [...(avgByPos.get(pos) ?? []), a.sum / a.n]);
  }
  const leagueAvg = new Map([...avgByPos].map(([p, xs]) => [p, xs.reduce((s, x) => s + x, 0) / xs.length]));
  const out: DefenseRow[] = [];
  for (const [k, a] of agg) {
    const [team, position] = k.split('|');
    const pg = a.sum / a.n;
    const raw = pg / Math.max(leagueAvg.get(position) ?? 1, 0.001);
    const ratio = 1 + (raw - 1) * (a.n / (a.n + DEFENSE_SHRINK_GAMES));
    out.push({ season, team, position, games: a.n, fp_allowed_pg: Math.round(pg * 100) / 100, ratio: Math.round(ratio * 1000) / 1000 });
  }
  return out.sort((a, b) => a.team.localeCompare(b.team) || a.position.localeCompare(b.position));
}
