import type { Asset } from './types';

export interface Rookie {
  id: string;
  name: string;
  position: string;
  team: string | null;
  value: number;
  tag: string | null;
  gap: number | null;
  rostered: boolean;
}

export interface PickTarget {
  pickId: string;
  label: string;
  overall: number;
  /** Best available rookie at that spot if the board goes in market-value order, and two alternates. */
  best: Rookie | null;
  alternates: Rookie[];
}

/** Highest market value first; a buy-low flag breaks near-ties; name keeps the order stable. */
export const rankRookies = (rs: Rookie[]): Rookie[] =>
  [...rs].sort((a, b) => b.value - a.value || (b.gap ?? -999) - (a.gap ?? -999) || a.name.localeCompare(b.name));

/**
 * For each of my picks in the next draft: the overall number (round-1)*teams+slot, and who would be left
 * if everyone ahead of me took the best player by market value. Rookies already on a roster are skipped.
 */
export function draftTargets(rookies: Rookie[], myPicks: Asset[], numTeams: number): PickTarget[] {
  const open = rankRookies(rookies.filter((r) => !r.rostered));
  return myPicks
    .filter((a) => a.pick)
    .map((a) => {
      const overall = (a.pick!.round - 1) * numTeams + a.pick!.slot;
      const rest = open.slice(overall - 1);
      return { pickId: a.id, label: a.name, overall, best: rest[0] ?? null, alternates: rest.slice(1, 3) };
    })
    .sort((a, b) => a.overall - b.overall);
}

/** The draft class is the earliest pick season still held by anyone. */
export function draftSeason(picks: Asset[]): number | null {
  const s = picks.filter((a) => a.pick).map((a) => a.pick!.season);
  return s.length ? Math.min(...s) : null;
}
