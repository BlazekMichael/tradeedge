import { clamp, mean, stdev } from '../scoring/math';
import { agePoints } from '../scoring/valueGap';
import { SKILL_POSITIONS, type Position } from '../types';
import { TRADE_CONFIG } from './config';
import { bestLineup } from './lineup';
import { effValue, type Asset, type LeagueInput, type Strategy, type TeamProfile } from './types';

/** Dynasty values lean on age; redraft ignores it. Roughly 0.7 (old RB) to 1.2 (young WR). */
export function ageFactor(position: Position, age: number | null, dynasty: boolean): number {
  if (!dynasty) return 1;
  return clamp(1 + agePoints(position, age) / 50, 0.6, 1.2);
}

/** Picks count at face value: they have no age curve. */
export const futureValueOf = (assets: Asset[], dynasty: boolean): number =>
  assets.reduce((s, a) => s + (a.position === 'PICK' ? a.value : effValue(a) * ageFactor(a.position, a.age, dynasty)), 0);

function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  const i = clamp(q * (sortedAsc.length - 1), 0, sortedAsc.length - 1);
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * (i - lo);
}

export interface Profiles {
  profiles: TeamProfile[];
  /** Below this market value a player is not a worthwhile trade chip. */
  minTradeValue: number;
}

export function buildProfiles(input: LeagueInput): Profiles {
  const { teams, slots, dynasty } = input;

  const base = teams.map((t) => {
    const lineup = bestLineup(t.assets, slots);
    const posStrength: Record<Position, number> = { QB: 0, RB: 0, WR: 0, TE: 0 };
    for (const a of lineup) posStrength[a.position] += effValue(a);
    const ages = lineup.map((a) => a.age).filter((x): x is number => x != null);
    return {
      t,
      lineup,
      lineupValue: lineup.reduce((s, a) => s + effValue(a), 0),
      futureValue: futureValueOf(t.assets, dynasty),
      ageAvg: ages.length ? mean(ages) : null,
      posStrength,
    };
  });

  const minTradeValue = quantile(
    base.flatMap((b) => b.lineup.map((a) => a.value)).filter((v) => v > 0).sort((a, b) => a - b),
    TRADE_CONFIG.minTradeValuePctile,
  );

  // Standing: lineup strength, plus the record in redraft once games have been played.
  const order = (key: (b: (typeof base)[number]) => number) => {
    const sorted = [...base].sort((a, b) => key(b) - key(a));
    return new Map(sorted.map((b, i) => [b.t.rosterId, i + 1]));
  };
  const byLineup = order((b) => b.lineupValue);
  const winPct = (t: (typeof base)[number]['t']) => {
    const g = (t.wins ?? 0) + (t.losses ?? 0) + (t.ties ?? 0);
    return g > 0 ? ((t.wins ?? 0) + 0.5 * (t.ties ?? 0)) / g : null;
  };
  const haveRecords = !dynasty && base.some((b) => winPct(b.t) != null);
  const byRecord = haveRecords ? order((b) => winPct(b.t) ?? 0) : null;
  const score = (b: (typeof base)[number]) =>
    byRecord ? (byLineup.get(b.t.rosterId)! + byRecord.get(b.t.rosterId)!) / 2 : byLineup.get(b.t.rosterId)!;
  const ranked = [...base].sort((a, b) => score(a) - score(b) || b.lineupValue - a.lineupValue);
  const rankOf = new Map(ranked.map((b, i) => [b.t.rosterId, i + 1]));

  const n = base.length;
  const third = Math.max(1, Math.ceil(n / 3));
  const autoOf = (rank: number): Strategy => (rank <= third ? 'contender' : rank > n - third ? 'rebuilder' : 'fringe');

  // Position strength relative to the rest of the league.
  const z: Record<Position, Map<number, number>> = { QB: new Map(), RB: new Map(), WR: new Map(), TE: new Map() };
  for (const pos of SKILL_POSITIONS) {
    const xs = base.map((b) => b.posStrength[pos]);
    const m = mean(xs);
    const s = stdev(xs);
    for (const b of base) z[pos].set(b.t.rosterId, s > 1e-9 ? (b.posStrength[pos] - m) / s : 0);
  }

  const profiles: TeamProfile[] = base.map((b) => {
    const rank = rankOf.get(b.t.rosterId)!;
    const strategyAuto = autoOf(rank);
    const lineupIds = new Set(b.lineup.map((a) => a.id));
    const needs = SKILL_POSITIONS.filter((p) => z[p].get(b.t.rosterId)! <= TRADE_CONFIG.needZ);
    const surplus = SKILL_POSITIONS.filter(
      (p) =>
        !needs.includes(p) &&
        b.t.assets.some((a) => a.position === p && !lineupIds.has(a.id) && a.value >= minTradeValue),
    );
    return {
      rosterId: b.t.rosterId,
      name: b.t.name,
      isMine: b.t.isMine,
      lineupIds: [...lineupIds],
      lineupValue: b.lineupValue,
      futureValue: b.futureValue,
      ageAvg: b.ageAvg,
      rank,
      strategyAuto,
      strategy: b.t.isMine && input.strategyOverride ? input.strategyOverride : strategyAuto,
      needs,
      surplus,
      posStrength: b.posStrength,
    };
  });

  return { profiles, minTradeValue };
}
