import { FINDER_CONFIG as F, TRADE_CONFIG as C } from './config';
import { applyRoster, explainFor, explainThem, sumSorted, utilityPct, vwGap } from './engine';
import { lineupValue } from './lineup';
import { buildProfiles } from './profile';
import { effGap, isPlayer, type Asset, type LeagueInput, type Suggestion, type TeamProfile } from './types';

export type TargetProblem = 'not_found' | 'on_my_team' | 'no_partner_value' | null;

export interface TargetResult {
  profiles: TeamProfile[];
  target: Asset | null;
  ownerName: string | null;
  problem: TargetProblem;
  suggestions: Suggestion[];
}

/**
 * "What would it take to get this player?" Packages my assets against one named target (optionally with
 * a partner throw-in to even the deal), keeping only deals that are roughly fair and that the other
 * side would not lose by under their own outlook. Ranked by how likely they are to say yes and what it costs me.
 */
export function findTradesForTarget(input: LeagueInput, targetId: string): TargetResult {
  const { profiles, minTradeValue } = buildProfiles(input);
  const meTeam = input.teams.find((t) => t.isMine);
  const me = profiles.find((p) => p.isMine);
  const none = (problem: TargetProblem, target: Asset | null = null, ownerName: string | null = null): TargetResult => ({
    profiles, target, ownerName, problem, suggestions: [],
  });
  if (!meTeam || !me) return none('not_found');

  if (meTeam.assets.some((a) => a.id === targetId)) return none('on_my_team', meTeam.assets.find((a) => a.id === targetId)!);
  const team = input.teams.find((t) => t.assets.some((a) => a.id === targetId));
  const target = team?.assets.find((a) => a.id === targetId);
  if (!team || !target) return none('not_found');
  const partner = profiles.find((p) => p.rosterId === team.rosterId)!;

  const { slots, dynasty } = input;
  const myBefore = { lineup: me.lineupValue, future: me.futureValue };
  const theirBefore = { lineup: partner.lineupValue, future: partner.futureValue };

  const eligible = meTeam.assets.filter((a) => a.value >= minTradeValue && a.tag !== 'elite_core');
  const byValue = (a: Asset, b: Asset) => b.value - a.value || a.id.localeCompare(b.id);
  const giveCands = [
    ...eligible.filter(isPlayer).sort(byValue).slice(0, F.givePlayers),
    ...eligible.filter((a) => !isPlayer(a)).sort(byValue).slice(0, F.givePicks),
  ];
  if (giveCands.length === 0 || target.value <= 0) return none('no_partner_value', target, partner.name);

  const throwIns = team.assets
    .filter((a) => a.id !== targetId && a.value >= minTradeValue && a.tag !== 'elite_core')
    .sort((a, b) => (effGap(b) ?? -999) - (effGap(a) ?? -999) || byValue(a, b))
    .slice(0, F.throwIns);
  const getSets: Asset[][] = [[target], ...throwIns.map((t) => [target, t])];

  const all: Suggestion[] = [];
  for (let ng = 1; ng <= C.maxGive; ng++) {
    const gives: Asset[][] = ng === 1 ? giveCands.map((a) => [a]) : pairs(giveCands);
    for (const give of gives) {
      const gv = sumSorted(give.map((a) => a.value));
      for (const get of getSets) {
        const rv = sumSorted(get.map((a) => a.value));
        const delta = (rv - gv) / Math.max(rv, gv, 1);
        if (Math.abs(delta) > C.fairTolerance) continue;
        if (!give.some(isPlayer) && !get.some(isPlayer)) continue;

        const myRoster = applyRoster(meTeam, give, get, input.rosterCap, slots);
        const theirRoster = applyRoster(team, get, give, input.rosterCap, slots);
        if (!myRoster || !theirRoster) continue;

        const mine = utilityPct(myBefore, myRoster.after, slots, dynasty, me.strategy);
        const theirs = utilityPct(theirBefore, theirRoster.after, slots, dynasty, partner.strategy);
        if (theirs.pct < C.partnerMinUtilityPct) continue;
        if (mine.pct < F.maxTargetLossPct) continue;

        const giveIds = new Set(give.map((a) => a.id));
        const getIds = new Set(get.map((a) => a.id));
        const edge = vwGap(get) - vwGap(give);
        const score = 2 * mine.pct + 2 * theirs.pct + 0.3 * edge - 30 * Math.abs(delta);
        const myNew = mine.lineup.filter((a) => getIds.has(a.id));
        const theirNew = theirs.lineup.filter((a) => giveIds.has(a.id));
        const myLineupPct = 100 * ((lineupValue(myRoster.after, slots) - me.lineupValue) / Math.max(me.lineupValue, 1));
        const base = { give, get, deltaPct: 100 * delta };
        all.push({
          partnerRosterId: partner.rosterId,
          partnerName: partner.name,
          partnerStrategy: partner.strategy,
          give,
          get,
          giveValue: Math.round(gv),
          getValue: Math.round(rv),
          deltaPct: Math.round(100 * delta * 10) / 10,
          edge: Math.round(edge * 10) / 10,
          myUtilityPct: Math.round(mine.pct * 10) / 10,
          partnerUtilityPct: Math.round(theirs.pct * 10) / 10,
          score: Math.round(score * 10) / 10,
          kind: 'target',
          myDrops: myRoster.drops,
          theirDrops: theirRoster.drops,
          forYou: explainFor(base, me, myNew, myLineupPct, myRoster.drops),
          forThem: explainThem(base, partner, theirNew, theirs.pct, dynasty, theirRoster.drops),
        });
      }
    }
  }

  all.sort(
    (a, b) =>
      b.score - a.score ||
      a.give.map((x) => x.id).join().localeCompare(b.give.map((x) => x.id).join()) ||
      a.get.map((x) => x.id).join().localeCompare(b.get.map((x) => x.id).join()),
  );
  // Keep the list varied: the same piece of mine should not anchor every offer.
  const used = new Map<string, number>();
  const picked: Suggestion[] = [];
  for (const s of all) {
    if (picked.length >= F.maxResults) break;
    if (s.give.some((a) => (used.get(a.id) ?? 0) >= F.perGiveAsset)) continue;
    picked.push(s);
    for (const a of s.give) used.set(a.id, (used.get(a.id) ?? 0) + 1);
  }
  return { profiles, target, ownerName: partner.name, problem: picked.length ? null : 'no_partner_value', suggestions: picked };
}

function pairs<T>(arr: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) out.push([arr[i], arr[j]]);
  return out;
}
