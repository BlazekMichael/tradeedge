import { TRADE_CONFIG as C, FINDER_CONFIG as F } from './config';
import { applyRoster, explainFor, explainThem, sumSorted, utilityPct, vwGap } from './engine';
import { lineupValue } from './lineup';
import { buildProfiles } from './profile';
import { isPlayer, type Asset, type LeagueInput, type Suggestion } from './types';

export type Verdict = 'great' | 'good' | 'fair' | 'poor';

export const VERDICT_TEXT: Record<Verdict, string> = {
  great: 'Great for you',
  good: 'Good for you',
  fair: 'Fair deal',
  poor: 'Not good for you',
};

/** Rates a deal from my side using market value and what it does to my lineup and future (by my outlook). */
export function verdictFor(deltaPct: number, myUtilityPct: number): Verdict {
  if (myUtilityPct >= 3 && deltaPct >= -5) return 'great';
  if (myUtilityPct >= 0.5 && deltaPct >= -10) return 'good';
  if (Math.abs(deltaPct) <= 10 && myUtilityPct >= -2) return 'fair';
  return 'poor';
}

export interface Evaluation {
  suggestion: Suggestion | null;
  verdict: Verdict | null;
  /** Would the other side plausibly accept: fair market value and not worse off under their own outlook. */
  theyMayAccept: boolean;
  problem: 'bad_input' | 'roster_limit' | null;
  counters: Suggestion[];
}

const pairKey = (s: { give: Asset[]; get: Asset[] }) => s.give.map((a) => a.id).sort().join() + '>' + s.get.map((a) => a.id).sort().join();

/** Builds the full numbers for any chosen deal, with no fairness filter applied. */
export function buildDeal(input: LeagueInput, partnerId: number, giveIds: string[], getIds: string[]): { s: Suggestion | null; problem: Evaluation['problem'] } {
  const { profiles } = buildProfiles(input);
  const meTeam = input.teams.find((t) => t.isMine);
  const team = input.teams.find((t) => t.rosterId === partnerId && !t.isMine);
  const me = profiles.find((p) => p.isMine);
  const partner = profiles.find((p) => p.rosterId === partnerId);
  if (!meTeam || !team || !me || !partner || giveIds.length === 0 || getIds.length === 0) return { s: null, problem: 'bad_input' };
  const mine = new Map(meTeam.assets.map((a) => [a.id, a]));
  const theirs = new Map(team.assets.map((a) => [a.id, a]));
  const give = [...new Set(giveIds)].map((x) => mine.get(x));
  const get = [...new Set(getIds)].map((x) => theirs.get(x));
  if (give.some((a) => !a) || get.some((a) => !a)) return { s: null, problem: 'bad_input' };
  return build(input, profiles, meTeam, team, me, partner, give as Asset[], get as Asset[]);
}

function build(input: LeagueInput, profiles: ReturnType<typeof buildProfiles>['profiles'], meTeam: LeagueInput['teams'][number], team: LeagueInput['teams'][number], me: any, partner: any, give: Asset[], get: Asset[]): { s: Suggestion | null; problem: Evaluation['problem'] } {
  const { slots, dynasty } = input;
  const gv = sumSorted(give.map((a) => a.value));
  const rv = sumSorted(get.map((a) => a.value));
  const delta = (rv - gv) / Math.max(rv, gv, 1);
  const myRoster = applyRoster(meTeam, give, get, input.rosterCap, slots);
  const theirRoster = applyRoster(team, get, give, input.rosterCap, slots);
  if (!myRoster || !theirRoster) return { s: null, problem: 'roster_limit' };
  const mine = utilityPct({ lineup: me.lineupValue, future: me.futureValue }, myRoster.after, slots, dynasty, me.strategy);
  const theirs = utilityPct({ lineup: partner.lineupValue, future: partner.futureValue }, theirRoster.after, slots, dynasty, partner.strategy);
  const giveIds = new Set(give.map((a) => a.id));
  const getIds = new Set(get.map((a) => a.id));
  const edge = vwGap(get) - vwGap(give);
  const score = 2 * mine.pct + 2 * theirs.pct + 0.3 * edge - 30 * Math.abs(delta);
  const myLineupPct = 100 * ((lineupValue(myRoster.after, slots) - me.lineupValue) / Math.max(me.lineupValue, 1));
  const base = { give, get, deltaPct: 100 * delta };
  return {
    problem: null,
    s: {
      partnerRosterId: partner.rosterId,
      partnerName: partner.name,
      partnerStrategy: partner.strategy,
      give, get,
      giveValue: Math.round(gv),
      getValue: Math.round(rv),
      deltaPct: Math.round(100 * delta * 10) / 10,
      edge: Math.round(edge * 10) / 10,
      myUtilityPct: Math.round(mine.pct * 10) / 10,
      partnerUtilityPct: Math.round(theirs.pct * 10) / 10,
      score: Math.round(score * 10) / 10,
      kind: 'offer',
      myDrops: myRoster.drops,
      theirDrops: theirRoster.drops,
      forYou: explainFor(base, me, mine.lineup.filter((a) => getIds.has(a.id)), myLineupPct, myRoster.drops),
      forThem: explainThem(base, partner, theirs.lineup.filter((a) => giveIds.has(a.id)), theirs.pct, dynasty, theirRoster.drops),
    },
  };
}

const accepts = (s: Suggestion) => Math.abs(s.deltaPct) <= 100 * C.fairTolerance + 0.05 && s.partnerUtilityPct >= C.partnerMinUtilityPct;

/**
 * Grades a deal someone proposed (or one I am drafting) and, when it is not already good for me,
 * suggests small changes that keep it acceptable to them: ask for one more piece, give one less,
 * or swap one of my pieces for another.
 */
export function evaluateOffer(input: LeagueInput, partnerId: number, giveIds: string[], getIds: string[]): Evaluation {
  const first = buildDeal(input, partnerId, giveIds, getIds);
  if (!first.s) return { suggestion: null, verdict: null, theyMayAccept: false, problem: first.problem, counters: [] };
  const s = first.s;
  const verdict = verdictFor(s.deltaPct, s.myUtilityPct);

  const { profiles, minTradeValue } = buildProfiles(input);
  const meTeam = input.teams.find((t) => t.isMine)!;
  const team = input.teams.find((t) => t.rosterId === partnerId)!;
  const me = profiles.find((p) => p.isMine)!;
  const partner = profiles.find((p) => p.rosterId === partnerId)!;
  const giveSet = new Set(s.give.map((a) => a.id));
  const getSet = new Set(s.get.map((a) => a.id));
  const byValue = (a: Asset, b: Asset) => b.value - a.value || a.id.localeCompare(b.id);
  const myPool = meTeam.assets.filter((a) => a.value >= minTradeValue && a.tag !== 'elite_core' && !giveSet.has(a.id)).sort(byValue).slice(0, 8);
  const theirPool = team.assets.filter((a) => a.value >= minTradeValue && !getSet.has(a.id)).sort((a, b) => (b.gap ?? -999) - (a.gap ?? -999) || byValue(a, b)).slice(0, 8);

  const tries: Array<[Asset[], Asset[]]> = [];
  if (s.get.length < C.maxGet) for (const t of theirPool) tries.push([s.give, [...s.get, t]]);
  if (s.give.length > 1) for (const g of s.give) tries.push([s.give.filter((x) => x.id !== g.id), s.get]);
  if (s.give.length < C.maxGive) for (const m of myPool) tries.push([[...s.give, m], s.get]);
  for (const g of s.give) for (const m of myPool) tries.push([s.give.map((x) => (x.id === g.id ? m : x)), s.get]);
  for (const g of s.get) for (const t of theirPool) tries.push([s.give, s.get.map((x) => (x.id === g.id ? t : x))]);

  const seen = new Set([pairKey(s)]);
  const found: Suggestion[] = [];
  for (const [give, get] of tries) {
    const k = pairKey({ give, get });
    if (seen.has(k)) continue;
    seen.add(k);
    if (!give.some(isPlayer) && !get.some(isPlayer)) continue;
    const r = build(input, profiles, meTeam, team, me, partner, give, get).s;
    if (!r || !accepts(r) || r.myUtilityPct < F.maxTargetLossPct) continue;
    // A counter has to be better for me than what was offered.
    if (r.myUtilityPct <= s.myUtilityPct && r.deltaPct <= s.deltaPct) continue;
    found.push(r);
  }
  found.sort((a, b) => b.score - a.score || pairKey(a).localeCompare(pairKey(b)));
  return { suggestion: s, verdict, theyMayAccept: accepts(s), problem: null, counters: verdict === 'great' ? [] : found.slice(0, 3) };
}
