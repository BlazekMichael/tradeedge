import type { AssetContext } from '../context/adjust';
import type { Position } from '../types';

export type Strategy = 'contender' | 'fringe' | 'rebuilder';

/** A trade chip is a skill-position player or a rookie draft pick. */
export type AssetPosition = Position | 'PICK';

export interface PickInfo {
  season: number;
  round: number;
  /** Projected draft slot of the original owner's pick (1 = first overall in the round). */
  slot: number;
  originalRosterId: number;
}

export interface Asset {
  id: string;
  name: string;
  position: AssetPosition;
  /** Players only: which roster spot the player occupies. Picks have none. */
  rosterSlot?: 'active' | 'ir' | 'taxi';
  pick?: PickInfo;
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
  /** Last season's fantasy points and expected points per game (players only), when known. */
  fpPg?: number | null;
  xfpPg?: number | null;
  /** Role trend, injury and schedule context (players only). Absent when there is no data, which means neutral. */
  context?: AssetContext | null;
}

export type PlayerAsset = Asset & { position: Position };
/** Market value with context applied: how much he is worth to the roster that holds him. Never use this for deal fairness. */
export const effValue = (a: Asset): number => a.value * (a.context?.mult ?? 1);

/** Value-vs-production gap nudged by context: a rising role looks cheaper than it is, a shrinking one pricier. */
export const effGap = (a: Asset): number | null => (a.gap == null ? null : a.gap + 50 * ((a.context?.mult ?? 1) - 1));

export const isPlayer = (a: Asset): a is PlayerAsset => a.position !== 'PICK';

export interface TeamInput {
  rosterId: number;
  name: string;
  assets: Asset[];
  wins: number | null;
  losses: number | null;
  ties: number | null;
  isMine: boolean;
  /** Players on the active roster (not IR or taxi), including positions this app does not model. Null if unknown. */
  activeCount?: number | null;
}

export interface LeagueInput {
  dynasty: boolean;
  /** Sleeper roster_positions, e.g. ["QB","RB","RB","WR","WR","TE","FLEX","SUPER_FLEX","BN",...] */
  slots: string[];
  teams: TeamInput[];
  /** User's manual strategy for their own team, if set. */
  strategyOverride: Strategy | null;
  /** Active roster limit (starters + bench). Null or missing means do not check. */
  rosterCap?: number | null;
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
  kind: 'value' | 'need' | 'target' | 'offer';
  /** Players each side would have to release to stay within the roster limit. */
  myDrops: Asset[];
  theirDrops: Asset[];
  forYou: string[];
  forThem: string[];
}
