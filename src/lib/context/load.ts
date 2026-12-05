import { connection } from 'next/server';
import type { Db } from '../supabase/admin';
import { adjustContext, CONTEXT_CONFIG, type AssetContext } from './adjust';
import { nflTeam, upcomingGames, type GameRow } from './schedule';

export interface ContextPlayer {
  sleeper_id: string;
  gsis_id: string | null;
  position: string;
  team: string | null;
  injury: string | null;
}

/** Yesterday as YYYY-MM-DD (UTC), so a game that kicks off tonight in US time still counts as upcoming. */
const today = (): string => new Date(Date.now() - 24 * 3600_000).toISOString().slice(0, 10);

/**
 * Role trend, schedule and injury context for a set of players, by Sleeper id. Anything missing (no stats yet,
 * offseason, a player without a team) simply yields neutral context, so callers never have to special-case it.
 */
export async function loadContexts(db: Db, players: ContextPlayer[], dynasty: boolean): Promise<Map<string, AssetContext>> {
  await connection();
  const out = new Map<string, AssetContext>();
  if (players.length === 0) return out;

  const seasonRes = await db.from('player_context').select('season').order('season', { ascending: false }).limit(1);
  if (seasonRes.error) throw new Error(`player_context select: ${seasonRes.error.message}`);
  const season = seasonRes.data?.[0]?.season as number | undefined;

  const trends = new Map<string, any>();
  const ratio = new Map<string, number>(); // team|position
  let games: GameRow[] = [];
  if (season != null) {
    const gsis = [...new Set(players.map((p) => p.gsis_id).filter((x): x is string => !!x))];
    const [d, g] = await Promise.all([
      db.from('defense_ratings').select('team,position,ratio').eq('season', season),
      db.from('nfl_games').select('season,week,home_team,away_team,gameday').eq('season', season).gte('gameday', today()),
    ]);
    if (d.error) throw new Error(`defense_ratings select: ${d.error.message}`);
    if (g.error) throw new Error(`nfl_games select: ${g.error.message}`);
    for (const r of d.data ?? []) ratio.set(`${r.team}|${r.position}`, Number(r.ratio));
    games = (g.data ?? []).map((r: any) => ({ season, week: r.week, home_team: r.home_team, away_team: r.away_team, gameday: r.gameday }));
    for (let i = 0; i < gsis.length; i += 150) {
      const { data, error } = await db.from('player_context').select('*').eq('season', season).in('gsis_id', gsis.slice(i, i + 150));
      if (error) throw new Error(`player_context select: ${error.message}`);
      for (const r of data ?? []) trends.set(r.gsis_id, r);
    }
  }

  const from = today();
  for (const p of players) {
    const t = p.gsis_id ? trends.get(p.gsis_id) : null;
    const upcoming = upcomingGames(games, p.team, from, CONTEXT_CONFIG.sosGames).map((u) => ({ opp: u.opp, ratio: ratio.get(`${u.opp}|${p.position}`) ?? 1 }));
    out.set(
      p.sleeper_id,
      adjustContext({
        position: p.position,
        injury: p.injury,
        dynasty,
        trend: t
          ? {
              label: t.trend_label,
              roleTrend: t.role_trend == null ? null : Number(t.role_trend),
              xfpRecent: t.xfp_recent == null ? null : Number(t.xfp_recent),
              xfpSeason: t.xfp_season == null ? null : Number(t.xfp_season),
              snapRecent: t.snap_recent == null ? null : Number(t.snap_recent),
              snapSeason: t.snap_season == null ? null : Number(t.snap_season),
              lastWeek: Number(t.last_week),
              asOfWeek: Number(t.as_of_week),
            }
          : null,
        upcoming,
      }),
    );
  }
  return out;
}

export { nflTeam };
