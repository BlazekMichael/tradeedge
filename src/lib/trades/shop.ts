import { FINDER_CONFIG as F, TRADE_CONFIG as C } from './config';
import { applyRoster, explainFor, explainThem, sumSorted, utilityPct, vwGap } from './engine';
import { lineupValue } from './lineup';
import { buildProfiles } from './profile';
import { effGap, isPlayer, type Asset, type LeagueInput, type Suggestion } from './types';

export const SHOP_CONFIG = {
  /** Assets considered from each partner roster, best production-vs-market first. */
  partnerPool: 8,
  /** Offers kept per partner, and per blocked player overall. */
  perPartner: 1,
  maxOffers: 5,
};

export interface ShopResult {
  asset: Asset | null;
  problem: 'not_mine' | 'no_value' | 'none' | null;
  offers: Suggestion[];
}

const pairs = <T,>(arr: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) out.push([arr[i], arr[j]]);
  return out;
};

/**
 * "What could I get for this player?" For one of my assets on the trade block, looks at what each other team
 * could send back (one piece, or two) so the deal is roughly fair, would not hurt me much and would not
 * hurt them under their own outlook. Best offer per team first, then the top few overall.
 */
export function shopAsset(input: LeagueInput, assetId: string): ShopResult {
  const { profiles, minTradeValue } = buildProfiles(input);
  const meTeam = input.teams.find((t) => t.isMine);
  const me = profiles.find((p) => p.isMine);
  const asset = meTeam?.assets.find((a) => a.id === assetId) ?? null;
  if (!meTeam || !me || !asset) return { asset: null, problem: 'not_mine', offers: [] };
  if (asset.value <= 0) return { asset, problem: 'no_value', offers: [] };

  const { slots, dynasty } = input;
  const myBefore = { lineup: me.lineupValue, future: me.futureValue };
  const give = [asset];
  const gv = sumSorted(give.map((a) => a.value));
  const bestPerPartner: Suggestion[] = [];

  for (const team of input.teams) {
    if (team.isMine) continue;
    const partner = profiles.find((p) => p.rosterId === team.rosterId)!;
    const theirBefore = { lineup: partner.lineupValue, future: partner.futureValue };
    const pool = team.assets
      .filter((a) => a.value >= minTradeValue && a.tag !== 'elite_core')
      .sort((a, b) => (effGap(b) ?? -999) - (effGap(a) ?? -999) || b.value - a.value || a.id.localeCompare(b.id))
      .slice(0, SHOP_CONFIG.partnerPool);
    const getSets: Asset[][] = [...pool.map((a) => [a]), ...pairs(pool)];

    const found: Suggestion[] = [];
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
      found.push({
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
        kind: 'need',
        myDrops: myRoster.drops,
        theirDrops: theirRoster.drops,
        forYou: explainFor(base, me, myNew, myLineupPct, myRoster.drops),
        forThem: explainThem(base, partner, theirNew, theirs.pct, dynasty, theirRoster.drops),
      });
    }
    found.sort((a, b) => b.score - a.score || a.get.map((x) => x.id).join().localeCompare(b.get.map((x) => x.id).join()));
    bestPerPartner.push(...found.slice(0, SHOP_CONFIG.perPartner));
  }

  bestPerPartner.sort((a, b) => b.score - a.score || a.partnerRosterId - b.partnerRosterId);
  const offers = bestPerPartner.slice(0, SHOP_CONFIG.maxOffers);
  return { asset, problem: offers.length ? null : 'none', offers };
}
