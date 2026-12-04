import type { Position } from '../types';
import type { TeamProfile } from './types';

export interface Fit {
  /** Positions where I am thin and they have spare depth. */
  theyCanHelp: Position[];
  /** Positions where they are thin and I have spare depth. */
  iCanHelp: Position[];
  /** 0 to 4: each matching position counts one, with a bonus when the match runs both ways. */
  score: number;
}

/** How well two teams complement each other, from needs and surplus. */
export function fitWith(me: TeamProfile, other: TeamProfile): Fit {
  const theyCanHelp = me.needs.filter((p) => other.surplus.includes(p));
  const iCanHelp = other.needs.filter((p) => me.surplus.includes(p));
  const bonus = theyCanHelp.length > 0 && iCanHelp.length > 0 ? 1 : 0;
  return { theyCanHelp, iCanHelp, score: theyCanHelp.length + iCanHelp.length + bonus };
}

/** Other teams, best trade fit first; ties fall to lineup rank then roster id so the order is stable. */
export function rankMates(profiles: TeamProfile[]): Array<{ team: TeamProfile; fit: Fit }> {
  const me = profiles.find((p) => p.isMine);
  if (!me) return [];
  return profiles
    .filter((p) => !p.isMine)
    .map((team) => ({ team, fit: fitWith(me, team) }))
    .sort((a, b) => b.fit.score - a.fit.score || a.team.rank - b.team.rank || a.team.rosterId - b.team.rosterId);
}
