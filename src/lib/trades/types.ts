import type { Position } from '../types';

export type Strategy = 'contender' | 'fringe' | 'rebuilder';

export interface Asset {
  id: string;
  name: string;
  position: Position;
  team: string | null;
  age: number | null;
  injury: string | null;
  /** FantasyCalc market value for the league's format. 0 when FantasyCalc has no value. */
  value: number;
  tag: string | null;
  gap: number | null;
  prod_pct: number | null;
  value_pct: number | null;
  games: number | null;
  flags: string[];
}

export interface TeamInput {
  rosterId: number;
  name: string;
  assets: Asset[];
  wins: number | null;
  losses: number | null;
  ties: number | null;
  isMine: boolean;
}

export interface LeagueInput {
  dynasty: boolean;
  /** Sleeper roster_positions, e.g. ["QB","RB","RB","WR","WR","TE","FLEX","SUPER_FLEX","BN",...] */
  slots: string[];
  teams: TeamInput[];
  /** User's manual strategy for their own team, if set. */
  strategyOverride: Strategy | null;
}

export interface TeamProfile {
  rosterId: number;
  name: string;
  isMine: boolean;
  lineupIds: string[];
  lineupValue: number;
  /** Sum of market value, age-adjusted in dynasty. */
  futureValue: number;
  ageAvg: number | null;
  rank: number;
  strategy: Strategy;
  strategyAuto: Strategy;
  needs: Position[];
  surplus: Position[];
  posStrength: Record<Position, number>;
}

export interface Suggestion {
  partnerRosterId: number;
  partnerName: string;
  partnerStrategy: Strategy;
  give: Asset[];
  get: Asset[];
  /** Consolidation-adjusted market value of each side. */
  giveValue: number;
  getValue: number;
  /** (get - give) / larger side. Positive means you receive more market value. */
  deltaPct: number;
  /** Value-weighted gap of what you get minus what you give. */
  edge: number;
  myUtilityPct: number;
  partnerUtilityPct: number;
  score: number;
  kind: 'value' | 'need';
  forYou: string[];
  forThem: string[];
}
