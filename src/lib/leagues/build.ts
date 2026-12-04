import { detectFormat } from '../format';
import type { LeagueFormat } from '../types';
import type { SleeperLeague, SleeperLeagueUser, SleeperRoster, SleeperTradedPick } from '../sources/sleeper';

export interface LeagueRecord {
  sleeper_league_id: string;
  season: number;
  name: string;
  my_roster_id: number | null;
  roster_positions: string[];
  scoring_settings: Record<string, number>;
  detected_format: LeagueFormat;
}

export interface RosterRecord {
  sleeper_roster_id: number;
  owner_sleeper_id: string | null;
  owner_name: string | null;
  team_name: string | null;
  wins: number | null;
  losses: number | null;
  ties: number | null;
  fpts: number | null;
  player_ids: string[];
  starter_ids: string[];
  reserve_ids: string[];
  taxi_ids: string[];
  is_mine: boolean;
}

export interface PickRecord {
  season: number;
  round: number;
  original_roster_id: number;
  current_roster_id: number;
}

export interface BuiltLeague {
  league: LeagueRecord;
  rosters: RosterRecord[];
  picks: PickRecord[];
  approximated: string[];
}

export interface BuildInput {
  league: SleeperLeague;
  rosters: SleeperRoster[];
  users: SleeperLeagueUser[];
  tradedPicks: SleeperTradedPick[];
  /** Link by Sleeper user id (first link), or keep an existing roster (refresh). */
  sleeperUserId?: string;
  myRosterId?: number | null;
}

/** "0" and Sleeper's placeholder ids are not players; keep real ids only. */
const ids = (xs: string[] | null | undefined): string[] => (xs ?? []).filter((x) => x && x !== '0');

/**
 * Rookie picks only exist in dynasty. Sleeper lists just the TRADED picks, so we create every
 * team's own picks for the next three drafts and then apply the trades on top.
 * ASSUMPTION: once the league's draft has started, this season's picks are spent, so the window
 * begins next season; before it, it begins this season.
 */
export function buildPicks(league: SleeperLeague, rosters: SleeperRoster[], traded: SleeperTradedPick[]): PickRecord[] {
  if (league.settings?.type !== 2) return [];
  const season = Number(league.season);
  const first = league.status === 'pre_draft' ? season : season + 1;
  const rounds = Math.min(Math.max(Number(league.settings?.draft_rounds) || 4, 1), 10);

  const owner = new Map<string, number>();
  const key = (s: number, r: number, orig: number) => `${s}:${r}:${orig}`;
  for (const t of traded) owner.set(key(Number(t.season), t.round, t.roster_id), t.owner_id);

  const out: PickRecord[] = [];
  for (let s = first; s < first + 3; s++) {
    for (let r = 1; r <= rounds; r++) {
      for (const ro of rosters) {
        out.push({
          season: s,
          round: r,
          original_roster_id: ro.roster_id,
          current_roster_id: owner.get(key(s, r, ro.roster_id)) ?? ro.roster_id,
        });
      }
    }
  }
  return out;
}

import { cleanName } from './names';

export function buildLeagueRecords(inp: BuildInput): BuiltLeague {
  const { league, rosters, users } = inp;
  const userById = new Map(users.map((u) => [u.user_id, u]));

  let myRoster: number | null = inp.myRosterId ?? null;
  if (inp.sleeperUserId) {
    const mine = rosters.find((r) => r.owner_id === inp.sleeperUserId);
    if (!mine) throw new Error('That Sleeper user does not own a team in this league');
    myRoster = mine.roster_id;
  }

  const detected = detectFormat(league);
  const rosterRows: RosterRecord[] = rosters.map((r) => {
    const u = r.owner_id ? userById.get(r.owner_id) : undefined;
    const s = r.settings ?? {};
    return {
      sleeper_roster_id: r.roster_id,
      owner_sleeper_id: r.owner_id,
      owner_name: cleanName(u?.display_name),
      team_name: cleanName(u?.metadata?.team_name),
      wins: s.wins ?? null,
      losses: s.losses ?? null,
      ties: s.ties ?? null,
      fpts: s.fpts == null ? null : s.fpts + (s.fpts_decimal ?? 0) / 100,
      player_ids: ids(r.players),
      starter_ids: ids(r.starters),
      reserve_ids: ids(r.reserve),
      taxi_ids: ids(r.taxi),
      is_mine: r.roster_id === myRoster,
    };
  });

  return {
    league: {
      sleeper_league_id: league.league_id,
      season: Number(league.season),
      name: league.name,
      my_roster_id: myRoster,
      roster_positions: league.roster_positions ?? [],
      scoring_settings: league.scoring_settings ?? {},
      detected_format: detected.format,
    },
    rosters: rosterRows,
    picks: buildPicks(league, rosters, inp.tradedPicks ?? []),
    approximated: detected.approximated.map(String),
  };
}
