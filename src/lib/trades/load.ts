import { applyOverride, normalizeFormat } from '../format';
import { formatLabel } from '../explorer/logic';
import { resolveFormatId } from '../leagues/sync';
import type { Db } from '../supabase/admin';
import type { LeagueFormat, Position } from '../types';
import type { Asset, LeagueInput, Strategy, TeamInput } from './types';

const SKILL = new Set(['QB', 'RB', 'WR', 'TE']);
const num = (v: unknown): number | null => (v == null ? null : Number(v));
const STRATEGIES = ['contender', 'fringe', 'rebuilder'];

export interface LoadedLeague {
  leagueId: string;
  leagueName: string;
  format: LeagueFormat;
  formatLabel: string;
  formatId: number | null;
  input: LeagueInput;
  /** True when FantasyCalc values exist for this format (trades are meaningless without them). */
  hasValues: boolean;
  myRosterId: number | null;
  /** Everyone's roster ids to display names for saved trades. */
  nameById: Map<string, string>;
}

/** Everything the trade engine needs, read through the signed-in user's client (RLS applies). */
export async function loadTradeInput(db: Db, leagueId: string): Promise<LoadedLeague | null> {
  const { data: league, error } = await db
    .from('leagues')
    .select('id,name,detected_format,format_override,roster_positions,strategy_override,my_roster_id')
    .eq('id', leagueId)
    .maybeSingle();
  if (error) throw new Error(`leagues select: ${error.message}`);
  if (!league) return null;

  const { data: rosters, error: rErr } = await db
    .from('league_rosters')
    .select('sleeper_roster_id,owner_name,team_name,wins,losses,ties,player_ids,reserve_ids,taxi_ids,is_mine')
    .eq('league_id', leagueId)
    .order('sleeper_roster_id');
  if (rErr) throw new Error(`league_rosters select: ${rErr.message}`);

  const format = applyOverride(normalizeFormat(league.detected_format), league.format_override);
  const formatId = await resolveFormatId(db, format);

  const idsOf = (r: any): string[] => [...new Set<string>([...(r.player_ids ?? []), ...(r.reserve_ids ?? []), ...(r.taxi_ids ?? [])])];
  const allIds = [...new Set((rosters ?? []).flatMap(idsOf))];

  const players = new Map<string, any>();
  const values = new Map<string, number>();
  const scores = new Map<string, any>();
  for (let i = 0; i < allIds.length; i += 150) {
    const chunk = allIds.slice(i, i + 150);
    const [p, v, s] = await Promise.all([
      db.from('players').select('sleeper_id,full_name,position,team,age,injury_status').in('sleeper_id', chunk),
      formatId == null
        ? Promise.resolve({ data: [], error: null })
        : db.from('fc_values_latest').select('sleeper_id,value').eq('format_id', formatId).in('sleeper_id', chunk),
      formatId == null
        ? Promise.resolve({ data: [], error: null })
        : db
            .from('player_scores')
            .select('sleeper_id,season,prod_pct,value_pct,value_gap,action_tag,games,flags')
            .eq('format_id', formatId)
            .in('sleeper_id', chunk)
            .order('season', { ascending: false }),
    ]);
    if (p.error) throw new Error(`players select: ${p.error.message}`);
    if (v.error) throw new Error(`fc_values_latest select: ${v.error.message}`);
    if (s.error) throw new Error(`player_scores select: ${s.error.message}`);
    for (const r of p.data ?? []) players.set(r.sleeper_id, r);
    for (const r of v.data ?? []) values.set(r.sleeper_id, Number(r.value));
    for (const r of s.data ?? []) if (!scores.has(r.sleeper_id)) scores.set(r.sleeper_id, r); // newest season first
  }

  const nameById = new Map<string, string>();
  const teams: TeamInput[] = (rosters ?? []).map((r) => {
    const assets: Asset[] = [];
    for (const id of idsOf(r)) {
      const p = players.get(id);
      if (!p || !SKILL.has(p.position)) continue; // K, DEF and IDP are not part of trades here
      const sc = scores.get(id);
      nameById.set(id, p.full_name);
      assets.push({
        id,
        name: p.full_name,
        position: p.position as Position,
        team: p.team ?? null,
        age: num(p.age),
        injury: p.injury_status ?? null,
        value: values.get(id) ?? 0,
        tag: sc?.action_tag ?? null,
        gap: num(sc?.value_gap),
        prod_pct: num(sc?.prod_pct),
        value_pct: num(sc?.value_pct),
        games: num(sc?.games),
        flags: sc?.flags ?? [],
      });
    }
    return {
      rosterId: r.sleeper_roster_id,
      name: r.team_name ?? r.owner_name ?? `Team ${r.sleeper_roster_id}`,
      assets,
      wins: r.wins,
      losses: r.losses,
      ties: r.ties,
      isMine: !!r.is_mine,
    };
  });

  const so = league.strategy_override as string | null;
  const input: LeagueInput = {
    dynasty: format.is_dynasty,
    slots: league.roster_positions ?? [],
    teams,
    strategyOverride: so && STRATEGIES.includes(so) ? (so as Strategy) : null,
  };
  return {
    leagueId,
    leagueName: league.name,
    format,
    formatLabel: formatLabel(format),
    formatId,
    input,
    hasValues: values.size > 0,
    myRosterId: league.my_roster_id,
    nameById,
  };
}
