import { applyOverride, normalizeFormat } from '../format';
import type { Db } from '../supabase/admin';
import type { LeagueFormat, Position } from '../types';
import { teamLabel } from './names';
import { resolveFormatId } from './sync';

export type Slot = 'starter' | 'bench' | 'reserve' | 'taxi';

export interface ScoreLite {
  prod_pct: number | null;
  value_pct: number | null;
  value_gap: number | null;
  action_tag: string | null;
  fc_value: number | null;
  fc_trend_30d: number | null;
  xfp_pg: number | null;
  fp_pg: number | null;
  games: number | null;
  flags: string[];
}

export interface RosterPlayer {
  sleeper_id: string;
  name: string;
  position: string | null;
  team: string | null;
  age: number | null;
  injury: string | null;
  slot: Slot;
  score: ScoreLite | null;
}

export interface LeagueView {
  league: {
    id: string;
    name: string;
    season: number;
    sleeper_league_id: string;
    last_synced_at: string | null;
    detected_format: LeagueFormat;
    format_override: Partial<LeagueFormat> | null;
    roster_positions: string[];
  };
  format: LeagueFormat;
  formatId: number | null;
  teamName: string | null;
  record: string | null;
  numTeams: number;
  players: RosterPlayer[];
  picks: Array<{ season: number; round: number; original_roster_id: number; own: boolean }>;
  scoresSeason: number | null;
  hasScores: boolean;
}

const POS_ORDER: Record<string, number> = { QB: 0, RB: 1, WR: 2, TE: 3 };
const num = (v: unknown): number | null => (v == null ? null : Number(v));

export async function getLeagueView(db: Db, leagueId: string): Promise<LeagueView | null> {
  const { data: league, error } = await db
    .from('leagues')
    .select('id,name,season,sleeper_league_id,last_synced_at,detected_format,format_override,roster_positions,my_roster_id')
    .eq('id', leagueId)
    .maybeSingle();
  if (error) throw new Error(`leagues select: ${error.message}`);
  if (!league) return null;

  const [{ data: rosters, error: rErr }, { data: picks, error: pErr }] = await Promise.all([
    db.from('league_rosters').select('*').eq('league_id', leagueId),
    db.from('league_picks').select('season,round,original_roster_id,current_roster_id').eq('league_id', leagueId),
  ]);
  if (rErr) throw new Error(`league_rosters select: ${rErr.message}`);
  if (pErr) throw new Error(`league_picks select: ${pErr.message}`);

  const mine = (rosters ?? []).find((r) => r.is_mine) ?? null;
  const format = applyOverride(normalizeFormat(league.detected_format), league.format_override);
  const formatId = await resolveFormatId(db, format);

  const slotOf = new Map<string, Slot>();
  if (mine) {
    for (const id of mine.player_ids as string[]) slotOf.set(id, 'bench');
    for (const id of mine.taxi_ids as string[]) slotOf.set(id, 'taxi');
    for (const id of mine.reserve_ids as string[]) slotOf.set(id, 'reserve');
    for (const id of mine.starter_ids as string[]) slotOf.set(id, 'starter');
    for (const id of [...(mine.taxi_ids as string[]), ...(mine.reserve_ids as string[])]) {
      if (!slotOf.has(id)) slotOf.set(id, 'bench');
    }
  }
  const allIds = [...slotOf.keys()];

  const playerRows: any[] = [];
  const scoreRows: any[] = [];
  for (let i = 0; i < allIds.length; i += 200) {
    const chunk = allIds.slice(i, i + 200);
    const { data: p, error: e1 } = await db
      .from('players')
      .select('sleeper_id,full_name,position,team,age,injury_status')
      .in('sleeper_id', chunk);
    if (e1) throw new Error(`players select: ${e1.message}`);
    playerRows.push(...(p ?? []));
    if (formatId != null) {
      const { data: s, error: e2 } = await db
        .from('player_scores')
        .select('sleeper_id,season,prod_pct,value_pct,value_gap,action_tag,fc_value,fc_trend_30d,xfp_pg,fp_pg,games,flags')
        .eq('format_id', formatId)
        .in('sleeper_id', chunk)
        .order('season', { ascending: false });
      if (e2) throw new Error(`player_scores select: ${e2.message}`);
      scoreRows.push(...(s ?? []));
    }
  }

  // newest season wins per player
  const scoreById = new Map<string, any>();
  for (const s of scoreRows) if (!scoreById.has(s.sleeper_id)) scoreById.set(s.sleeper_id, s);
  const byId = new Map(playerRows.map((p) => [p.sleeper_id as string, p]));

  const players: RosterPlayer[] = allIds.map((id) => {
    const p = byId.get(id);
    const s = scoreById.get(id);
    return {
      sleeper_id: id,
      name: p?.full_name ?? `Unknown player (${id})`,
      position: p?.position ?? null,
      team: p?.team ?? null,
      age: num(p?.age),
      injury: p?.injury_status ?? null,
      slot: slotOf.get(id)!,
      score: s
        ? {
            prod_pct: num(s.prod_pct), value_pct: num(s.value_pct), value_gap: num(s.value_gap),
            action_tag: s.action_tag, fc_value: num(s.fc_value), fc_trend_30d: num(s.fc_trend_30d),
            xfp_pg: num(s.xfp_pg), fp_pg: num(s.fp_pg), games: num(s.games), flags: s.flags ?? [],
          }
        : null,
    };
  });
  players.sort(
    (a, b) =>
      (POS_ORDER[a.position ?? ''] ?? 9) - (POS_ORDER[b.position ?? ''] ?? 9) ||
      (b.score?.fc_value ?? -1) - (a.score?.fc_value ?? -1) ||
      a.name.localeCompare(b.name),
  );

  const myId = league.my_roster_id as number | null;
  const myPicks = (picks ?? [])
    .filter((p) => p.current_roster_id === myId)
    .map((p) => ({
      season: p.season as number, round: p.round as number, original_roster_id: p.original_roster_id as number,
      own: p.original_roster_id === myId,
    }))
    .sort((a, b) => a.season - b.season || a.round - b.round || Number(b.own) - Number(a.own));

  const record = mine && mine.wins != null ? `${mine.wins}-${mine.losses ?? 0}${mine.ties ? `-${mine.ties}` : ''}` : null;
  return {
    league: {
      id: league.id, name: league.name, season: league.season, sleeper_league_id: league.sleeper_league_id,
      last_synced_at: league.last_synced_at, detected_format: normalizeFormat(league.detected_format),
      format_override: league.format_override, roster_positions: league.roster_positions ?? [],
    },
    format, formatId,
    teamName: mine ? teamLabel({ ...mine, sleeper_roster_id: mine.sleeper_roster_id }) : null,
    record,
    numTeams: (rosters ?? []).length,
    players,
    picks: myPicks,
    scoresSeason: scoreRows[0]?.season ?? null,
    hasScores: scoreById.size > 0,
  };
}

export type { Position };
