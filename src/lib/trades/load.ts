import { attachContext } from '../context/attach';
import { applyOverride, normalizeFormat } from '../format';
import { formatLabel } from '../explorer/logic';
import { resolveFormatId } from '../leagues/sync';
import type { Db } from '../supabase/admin';
import type { LeagueFormat, Position } from '../types';
import { teamLabel } from '../leagues/names';
import { lineupValue } from './lineup';
import { buildPickValuer, makePickAssets, projectedSlots, type FcPickRow } from './picks';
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
  /** Every player id on any roster in the league (including positions this app does not model). */
  rosteredIds: Set<string>;
  /** Dynasty only: how many picks were valued, and why picks may be missing from trades. */
  pickCount: number;
  picksNote: string | null;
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
    .select('sleeper_roster_id,owner_sleeper_id,owner_name,team_name,wins,losses,ties,player_ids,reserve_ids,taxi_ids,is_mine')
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
      db.from('players').select('sleeper_id,full_name,position,team,age,injury_status,gsis_id').in('sleeper_id', chunk),
      formatId == null
        ? Promise.resolve({ data: [], error: null })
        : db.from('fc_values_latest').select('sleeper_id,value').eq('format_id', formatId).in('sleeper_id', chunk),
      formatId == null
        ? Promise.resolve({ data: [], error: null })
        : db
            .from('player_scores')
            .select('sleeper_id,season,prod_pct,value_pct,value_gap,action_tag,games,flags,fp_pg,xfp_pg')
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
    const ir = new Set<string>(r.reserve_ids ?? []);
    const taxi = new Set<string>(r.taxi_ids ?? []);
    const activeCount = idsOf(r).filter((id) => !ir.has(id) && !taxi.has(id)).length;
    for (const id of idsOf(r)) {
      const p = players.get(id);
      if (!p || !SKILL.has(p.position)) continue; // K, DEF and IDP are not part of trades here
      const sc = scores.get(id);
      nameById.set(id, p.full_name);
      assets.push({
        id,
        name: p.full_name,
        position: p.position as Position,
        rosterSlot: ir.has(id) ? 'ir' : taxi.has(id) ? 'taxi' : 'active',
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
        fpPg: num(sc?.fp_pg),
        xfpPg: num(sc?.xfp_pg),
      });
    }
    return {
      rosterId: r.sleeper_roster_id,
      name: teamLabel(r),
      assets,
      wins: r.wins,
      losses: r.losses,
      ties: r.ties,
      isMine: !!r.is_mine,
      activeCount,
    };
  });

  // Role trend, injury and schedule context. Skipped quietly if the context tables are not there yet.
  const gsisById = new Map<string, string | null>([...players].map(([id, p]) => [id, p.gsis_id ?? null]));
  await attachContext(db, teams.flatMap((t) => t.assets), format.is_dynasty, gsisById);

  // Rookie picks (dynasty): value each pick from FantasyCalc by its projected draft slot.
  let pickCount = 0;
  let picksNote: string | null = null;
  if (format.is_dynasty) {
    const [{ data: pickRows, error: pkErr }, { data: fcPicks, error: fpErr }] = await Promise.all([
      db.from('league_picks').select('season,round,original_roster_id,current_roster_id').eq('league_id', leagueId),
      formatId == null
        ? Promise.resolve({ data: [] as any[], error: null })
        : db.from('fc_values_latest').select('player_name,value').eq('format_id', formatId).eq('is_pick', true),
    ]);
    if (pkErr) throw new Error(`league_picks select: ${pkErr.message}`);
    if (fpErr) throw new Error(`fc_values_latest picks select: ${fpErr.message}`);
    const valuer = buildPickValuer((fcPicks ?? []).map((r: any): FcPickRow => ({ name: r.player_name, value: Number(r.value) })));
    const slotOf = projectedSlots(teams.map((t) => ({ rosterId: t.rosterId, lineup: lineupValue(t.assets, league.roster_positions ?? []) })));
    const teamName = new Map(teams.map((t) => [t.rosterId, t.name]));
    const byOwner = makePickAssets({
      picks: (pickRows ?? []).map((r: any) => ({
        season: Number(r.season),
        round: Number(r.round),
        original_roster_id: Number(r.original_roster_id),
        current_roster_id: Number(r.current_roster_id),
      })),
      nameOf: (id) => teamName.get(id) ?? `Team ${id}`,
      slotOf,
      numTeams: teams.length,
      valuer,
    });
    for (const t of teams) {
      const mine = byOwner.get(t.rosterId) ?? [];
      for (const a of mine) nameById.set(a.id, a.name);
      t.assets.push(...mine);
      pickCount += mine.length;
    }
    if ((pickRows ?? []).length === 0) picksNote = 'No draft picks are stored for this league yet. Refresh the league from its page.';
    else if (pickCount === 0) picksNote = 'FantasyCalc has no draft pick values for this format yet, so picks are left out of trades.';
  }

  const so = league.strategy_override as string | null;
  const input: LeagueInput = {
    dynasty: format.is_dynasty,
    slots: league.roster_positions ?? [],
    teams,
    strategyOverride: so && STRATEGIES.includes(so) ? (so as Strategy) : null,
    rosterCap: (() => {
      const n = (league.roster_positions ?? []).filter((x: string) => x !== 'IR' && x !== 'TAXI').length;
      return n > 0 ? n : null;
    })(),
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
    rosteredIds: new Set(allIds),
    pickCount,
    picksNote,
  };
}
