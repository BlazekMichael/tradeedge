import { applyOverride, normalizeFormat } from '../format';
import {
  getLeague, getLeagueRosters, getLeagueTradedPicks, getLeagueUsers, getUser,
} from '../sources/sleeper';
import type { Db } from '../supabase/admin';
import type { LeagueFormat } from '../types';
import { buildLeagueRecords } from './build';

function fail(what: string, error: { message: string } | null): asserts error is null {
  if (error) throw new Error(`${what}: ${error.message}`);
}

export interface SyncedLeague {
  leagueId: string;
  name: string;
  format: LeagueFormat;
  approximated: string[];
}

/**
 * Pull a league from Sleeper and store it for this user (league, every roster, pick ownership).
 * Uses the signed-in user's client, so RLS guarantees rows can only be written for them.
 * format_override and strategy_override are not in the payload, so a re-sync never erases them.
 */
export async function syncLeague(
  db: Db,
  userId: string,
  sleeperLeagueId: string,
  who: { sleeperUserId?: string; myRosterId?: number | null },
): Promise<SyncedLeague> {
  const [league, rosters, users, tradedPicks] = await Promise.all([
    getLeague(sleeperLeagueId),
    getLeagueRosters(sleeperLeagueId),
    getLeagueUsers(sleeperLeagueId),
    getLeagueTradedPicks(sleeperLeagueId),
  ]);
  if (!league || !rosters) throw new Error('Sleeper did not return that league');
  if ((league.season ?? '') === '') throw new Error('Unexpected Sleeper response');

  // Managers who left the league are missing from its user list; look them up so their team is not nameless.
  const known = new Set((users ?? []).map((u) => u.user_id));
  const missing = [...new Set(rosters.map((r) => r.owner_id).filter((id): id is string => !!id && !known.has(id)))].slice(0, 30);
  const extra = await Promise.all(missing.map((id) => getUser(id).catch(() => null)));
  const allUsers = [
    ...(users ?? []),
    ...extra.filter((u): u is NonNullable<typeof u> => !!u).map((u) => ({ user_id: u.user_id, display_name: u.display_name, metadata: null })),
  ];

  const built = buildLeagueRecords({ league, rosters, users: allUsers, tradedPicks: tradedPicks ?? [], ...who });

  const { data: row, error } = await db
    .from('leagues')
    .upsert(
      { user_id: userId, ...built.league, last_synced_at: new Date().toISOString() },
      { onConflict: 'user_id,sleeper_league_id' },
    )
    .select('id, format_override')
    .single();
  fail('leagues upsert', error);
  const leagueId = row!.id as string;

  const { error: rErr } = await db
    .from('league_rosters')
    .upsert(built.rosters.map((r) => ({ ...r, league_id: leagueId })), { onConflict: 'league_id,sleeper_roster_id' });
  fail('league_rosters upsert', rErr);

  const { error: dErr } = await db.from('league_picks').delete().eq('league_id', leagueId);
  fail('league_picks delete', dErr);
  if (built.picks.length > 0) {
    const { error: pErr } = await db.from('league_picks').insert(built.picks.map((p) => ({ ...p, league_id: leagueId })));
    fail('league_picks insert', pErr);
  }

  const format = applyOverride(built.league.detected_format, row!.format_override as Partial<LeagueFormat> | null);
  return { leagueId, name: built.league.name, format, approximated: built.approximated };
}

/** scoring_formats.id for a format (the table is seeded with all 144 combinations). */
export async function resolveFormatId(db: Db, f: LeagueFormat): Promise<number | null> {
  const n = normalizeFormat(f as Partial<LeagueFormat> & Record<string, unknown>);
  const { data, error } = await db
    .from('scoring_formats')
    .select('id')
    .eq('is_dynasty', n.is_dynasty)
    .eq('num_qbs', n.num_qbs)
    .eq('num_teams', n.num_teams)
    .eq('ppr', n.ppr)
    .eq('tep', n.tep)
    .limit(1);
  fail('scoring_formats select', error);
  return data && data[0] ? (data[0].id as number) : null;
}
