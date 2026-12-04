import { fetchJson } from '../http';

const BASE = 'https://api.sleeper.app/v1';

export interface SleeperState {
  season: string;
  week: number;
  season_type: string;
  display_week: number;
}

export interface SleeperUser {
  user_id: string;
  username: string;
  display_name: string;
  avatar: string | null;
}

export interface SleeperLeague {
  league_id: string;
  name: string;
  season: string;
  status: string;
  total_rosters: number;
  settings: Record<string, any>;
  scoring_settings: Record<string, number>;
  roster_positions: string[];
  previous_league_id?: string | null;
}

export interface SleeperRoster {
  roster_id: number;
  owner_id: string | null;
  players: string[] | null;
  starters: string[] | null;
  reserve: string[] | null;
  taxi: string[] | null;
  settings: { wins?: number; losses?: number; ties?: number; fpts?: number; fpts_decimal?: number };
}

export interface SleeperLeagueUser {
  user_id: string;
  display_name: string;
  metadata?: { team_name?: string } | null;
}

export interface SleeperTradedPick {
  season: string;
  round: number;
  roster_id: number; // original owner
  owner_id: number; // current owner (a roster_id)
}

export interface SleeperPlayer {
  player_id: string;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  position?: string | null;
  team?: string | null;
  age?: number | null;
  birth_date?: string | null;
  years_exp?: number | null;
  status?: string | null;
  injury_status?: string | null;
  search_rank?: number | null;
  active?: boolean | null;
  number?: number | null;
  college?: string | null;
  depth_chart_order?: number | null;
  depth_chart_position?: string | null;
  fantasy_positions?: string[] | null;
}

export const getState = () => fetchJson<SleeperState>(`${BASE}/state/nfl`);
export const getUser = (username: string) =>
  fetchJson<SleeperUser | null>(`${BASE}/user/${encodeURIComponent(username)}`);
export const getUserLeagues = (userId: string, season: string | number) =>
  fetchJson<SleeperLeague[]>(`${BASE}/user/${encodeURIComponent(userId)}/leagues/nfl/${season}`);
export const getLeague = (leagueId: string) =>
  fetchJson<SleeperLeague>(`${BASE}/league/${encodeURIComponent(leagueId)}`);
export const getLeagueRosters = (leagueId: string) =>
  fetchJson<SleeperRoster[]>(`${BASE}/league/${encodeURIComponent(leagueId)}/rosters`);
export const getLeagueUsers = (leagueId: string) =>
  fetchJson<SleeperLeagueUser[]>(`${BASE}/league/${encodeURIComponent(leagueId)}/users`);
export const getLeagueTradedPicks = (leagueId: string) =>
  fetchJson<SleeperTradedPick[]>(`${BASE}/league/${encodeURIComponent(leagueId)}/traded_picks`);
/** ~5 MB. Sleeper asks for at most one call per day: cache in Postgres. */
export const getAllPlayers = () => fetchJson<Record<string, SleeperPlayer>>(`${BASE}/players/nfl`);

export interface SleeperTransaction {
  transaction_id: string;
  type: string;
  status: string;
  leg: number;
  created: number;
  roster_ids: number[];
  adds: Record<string, number> | null;
  drops: Record<string, number> | null;
  draft_picks: Array<{ season: string; round: number; roster_id: number; previous_owner_id: number; owner_id: number }>;
}

/** One week of transactions (week 0 holds offseason moves). Empty when Sleeper has none. */
export const getLeagueTransactions = (leagueId: string, week: number) =>
  fetchJson<SleeperTransaction[] | null>(`${BASE}/league/${encodeURIComponent(leagueId)}/transactions/${week}`);

export interface SleeperMatchup { roster_id: number; matchup_id: number | null; points?: number }
/** One week's pairings. Future weeks list the scheduled matchup_id for each roster once Sleeper has set the schedule. */
export const getLeagueMatchups = (leagueId: string, week: number) =>
  fetchJson<SleeperMatchup[] | null>(`${BASE}/league/${encodeURIComponent(leagueId)}/matchups/${week}`);
