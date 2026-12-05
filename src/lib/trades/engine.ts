import { ordinal } from '../explorer/logic';
import type { Position } from '../types';
import { TRADE_CONFIG as C } from './config';
import { bestLineup, lineupValue } from './lineup';
import { buildProfiles, futureValueOf } from './profile';
import { effGap, effValue, isPlayer, type Asset, type LeagueInput, type Strategy, type Suggestion, type TeamInput, type TeamProfile } from './types';

const SELL = ['sell', 'strong_sell'];
const BUY = ['buy', 'strong_buy'];

export const sumSorted = (vals: number[]) => {
  const v = [...vals].sort((a, b) => b - a);
  return v.reduce((s, x, i) => s + (i === 0 ? x : x * C.depthDiscount), 0);
};

function combos<T>(arr: T[], k: number): T[][] {
  if (k === 1) return arr.map((x) => [x]);
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) out.push([arr[i], arr[j]]);
  return out;
}

export function vwGap(assets: Asset[]): number {
  const tot = assets.reduce((s, a) => s + a.value, 0);
  if (tot <= 0) return 0;
  return assets.reduce((s, a) => s + (effGap(a) ?? 0) * a.value, 0) / tot;
}

/**
 * A team's roster after a trade, including the players it must release if the trade pushes it
 * past the active roster limit. The cheapest bench players go first; lineup players and the
 * players just received never do. Returns null when there is nobody it could release.
 */
export function applyRoster(
  team: TeamInput,
  out: Asset[],
  incoming: Asset[],
  cap: number | null | undefined,
  slots: string[],
): { after: Asset[]; drops: Asset[] } | null {
  const outIds = new Set(out.map((a) => a.id));
  const after = [...team.assets.filter((a) => !outIds.has(a.id)), ...incoming];
  if (cap == null || team.activeCount == null) return { after, drops: [] };

  const freed = out.filter((a) => isPlayer(a) && (a.rosterSlot ?? 'active') === 'active').length;
  const added = incoming.filter(isPlayer).length;
  const count = team.activeCount - freed + added;
  // A team already over the limit (offseason) is only held to not getting any bigger.
  const over = count - Math.max(cap, team.activeCount);
  if (over <= 0) return { after, drops: [] };

  const inIds = new Set(incoming.map((a) => a.id));
  const lineup = new Set(bestLineup(after, slots).map((a) => a.id));
  const droppable = after
    .filter((a) => isPlayer(a) && (a.rosterSlot ?? 'active') === 'active' && !lineup.has(a.id) && !inIds.has(a.id))
    .sort((a, b) => a.value - b.value || a.id.localeCompare(b.id));
  if (droppable.length < over) return null;
  const drops = droppable.slice(0, over);
  const dropIds = new Set(drops.map((a) => a.id));
  return { after: after.filter((a) => !dropIds.has(a.id)), drops };
}

/** How much better (percent) a team is after a trade, by what its strategy cares about. */
export function utilityPct(
  before: { lineup: number; future: number },
  after: Asset[],
  slots: string[],
  dynasty: boolean,
  strategy: Strategy,
): { pct: number; lineup: Asset[] } {
  const lineup = bestLineup(after, slots);
  const L1 = lineup.reduce((s, a) => s + effValue(a), 0);
  const F1 = futureValueOf(after, dynasty);
  const dL = (L1 - before.lineup) / Math.max(before.lineup, 1);
  const dF = (F1 - before.future) / Math.max(before.future, 1);
  const [wl, wf] = C.weights[strategy];
  return { pct: 100 * (wl * dL + wf * dF), lineup };
}

const names = (xs: Asset[]) => xs.map((a) => a.name).join(' + ');

/** Context notes worth showing for these players: role changes, schedule and injuries, one or two per player. */
export function contextLines(assets: Asset[], prefix: string): string[] {
  const out: string[] = [];
  for (const a of assets) {
    if (!isPlayer(a) || !a.context) continue;
    for (const n of a.context.notes.slice(0, 2)) out.push(`${prefix}${a.name}: ${n}`);
  }
  return out;
}
const sign = (n: number) => (n >= 0 ? `+${n.toFixed(1)}` : n.toFixed(1));

export function explainFor(
  s: { give: Asset[]; get: Asset[]; deltaPct: number },
  me: TeamProfile,
  myNewStarters: Asset[],
  myLineupPct: number,
  myDrops: Asset[],
): string[] {
  const out: string[] = [];
  for (const a of s.give) {
    if (!isPlayer(a)) {
      out.push(
        me.strategy === 'contender'
          ? `${a.name} is future draft capital. As a contender you gain more from lineup help than from a pick.`
          : `${a.name} is future draft capital and does not help your lineup this season.`,
      );
    } else if (a.tag && SELL.includes(a.tag) && a.value_pct != null && a.prod_pct != null) {
      out.push(`Sell high on ${a.name}: the market values him at the ${ordinal(a.value_pct)} percentile but his production is only at the ${ordinal(a.prod_pct)} (gap ${sign(a.gap ?? 0)}).`);
    } else {
      out.push(`${a.name} is spare ${a.position} depth outside your best lineup, so giving him up costs you little.`);
    }
  }
  for (const a of s.get) {
    if (!isPlayer(a)) {
      out.push(
        me.strategy === 'rebuilder'
          ? `${a.name} is the kind of asset a rebuild runs on, and you can also use it as a chip in a later deal.`
          : `${a.name} adds future value you can spend on a rookie or in a later trade.`,
      );
    } else if (a.tag && BUY.includes(a.tag) && a.value_pct != null && a.prod_pct != null) {
      out.push(`Buy low on ${a.name}: production at the ${ordinal(a.prod_pct)} percentile against a market value at the ${ordinal(a.value_pct)} (gap ${sign(a.gap ?? 0)}).`);
    } else if (me.needs.includes(a.position)) {
      out.push(`${a.name} addresses your weakness at ${a.position}.`);
    }
  }
  if (myNewStarters.length) {
    out.push(`${names(myNewStarters)} would start for you; your lineup value changes by ${sign(myLineupPct)}%.`);
  } else {
    out.push(`Your starting lineup value changes by ${sign(myLineupPct)}%.`);
  }
  out.push(
    Math.abs(s.deltaPct) < 1
      ? 'Market values are essentially equal.'
      : `By market value you receive ${Math.abs(s.deltaPct).toFixed(0)}% ${s.deltaPct > 0 ? 'more' : 'less'} (after a small discount for multi-player packages).`,
  );
  if (myDrops.length) {
    out.push(`Roster limit: you would need to release ${names(myDrops)}${myDrops.every((a) => a.value === 0) ? ' (no market value)' : ''}.`);
  }
  out.push(...contextLines(s.give, 'Giving up '));
  out.push(...contextLines(s.get, 'Getting '));
  for (const a of s.get) {
    if (a.injury && !a.context?.notes.some((n) => n.startsWith('Listed'))) out.push(`Check status: ${a.name} is listed ${a.injury}.`);
    if (a.flags.includes('low_sample')) out.push(`${a.name} has a small sample of games, so his numbers are less certain.`);
  }
  return out;
}

export function explainThem(
  s: { give: Asset[]; get: Asset[] },
  partner: TeamProfile,
  theirNewStarters: Asset[],
  theirPct: number,
  dynasty: boolean,
  theirDrops: Asset[],
): string[] {
  const out: string[] = [];
  const how =
    partner.strategy === 'contender'
      ? `They look like a contender, so they weigh lineup strength: ${sign(theirPct)}% overall.`
      : partner.strategy === 'rebuilder'
        ? `They look like a rebuilder, so they weigh long-term value${dynasty ? ' and age' : ''}: ${sign(theirPct)}% overall.`
        : `They sit in the middle, so they weigh both now and later: ${sign(theirPct)}% overall.`;
  out.push(how);
  if (theirNewStarters.length) {
    out.push(`${names(theirNewStarters)} would start for them at ${[...new Set(theirNewStarters.map((a) => a.position))].join('/')}.`);
  }
  const needMatch = s.give.filter((a) => isPlayer(a) && partner.needs.includes(a.position));
  if (needMatch.length) out.push(`It fills their need at ${[...new Set(needMatch.map((a) => a.position))].join('/')}.`);
  const lineup = new Set(partner.lineupIds);
  const bench = s.get.filter((a) => isPlayer(a) && !lineup.has(a.id));
  if (bench.length) out.push(`${names(bench)} ${bench.length > 1 ? 'are' : 'is'} not in their best lineup.`);
  const theirPicksIn = s.give.filter((a) => !isPlayer(a));
  const theirPicksOut = s.get.filter((a) => !isPlayer(a));
  if (theirPicksIn.length) {
    out.push(
      partner.strategy === 'rebuilder'
        ? `${names(theirPicksIn)} suits a rebuilder: it is future value rather than a lineup piece.`
        : `${names(theirPicksIn)} adds draft capital to their side.`,
    );
  }
  if (theirPicksOut.length) {
    out.push(
      partner.strategy === 'contender'
        ? `A contender can spend ${names(theirPicksOut)} to get stronger now.`
        : `They give up ${names(theirPicksOut)}, so they would be paying in future value.`,
    );
  }
  if (theirDrops.length) out.push(`They would need to release ${names(theirDrops)} to stay within the roster limit.`);
  return out;
}

export interface TradeResult {
  profiles: TeamProfile[];
  suggestions: Suggestion[];
}

export function suggestTrades(input: LeagueInput): TradeResult {
  const { profiles, minTradeValue } = buildProfiles(input);
  const meTeam = input.teams.find((t) => t.isMine);
  const me = profiles.find((p) => p.isMine);
  if (!meTeam || !me) return { profiles, suggestions: [] };

  const { slots, dynasty } = input;
  const myBefore = { lineup: me.lineupValue, future: me.futureValue };
  const myLineup = new Set(me.lineupIds);
  const all: Suggestion[] = [];

  const giveCands = (() => {
    const eligible = meTeam.assets.filter((a) => a.value >= minTradeValue && a.tag !== 'elite_core' && !(a.tag && BUY.includes(a.tag)));
    const fading = (a: Asset) => isPlayer(a) && (a.context?.mult ?? 1) <= 0.9;
    const sells = eligible.filter((a) => (a.tag && SELL.includes(a.tag)) || fading(a));
    const depth = eligible.filter((a) => isPlayer(a) && !myLineup.has(a.id) && me.surplus.includes(a.position) && !sells.includes(a));
    const rank = (a: Asset) => (a.tag && SELL.includes(a.tag) ? 1 : 0) + (fading(a) ? 1 : 0);
    const players = [...sells, ...depth]
      .sort((a, b) => rank(b) - rank(a) || b.value - a.value || a.id.localeCompare(b.id))
      .slice(0, C.poolGive);
    const picks = eligible
      .filter((a) => !isPlayer(a))
      .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id))
      .slice(0, C.pickPoolGive);
    return [...players, ...picks];
  })();
  if (giveCands.length === 0) return { profiles, suggestions: [] };

  for (const partner of profiles) {
    if (partner.isMine) continue;
    const team = input.teams.find((t) => t.rosterId === partner.rosterId)!;
    const theirBefore = { lineup: partner.lineupValue, future: partner.futureValue };

    const playerGets = team.assets
      .filter(
        (a) =>
          isPlayer(a) &&
          a.value >= minTradeValue &&
          a.tag !== 'elite_core' &&
          a.tag !== 'fade' &&
          !(a.tag && SELL.includes(a.tag)) &&
          (a.context?.mult ?? 1) >= 0.85 &&
          ((a.tag && BUY.includes(a.tag)) || (a.context?.mult ?? 1) >= 1.12 || me.needs.includes(a.position as never)),
      )
      .sort((a, b) => (effGap(b) ?? -999) - (effGap(a) ?? -999) || b.value - a.value || a.id.localeCompare(b.id))
      .slice(0, C.poolGet);
    const pickGets = team.assets
      .filter((a) => !isPlayer(a) && a.value >= minTradeValue)
      .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id))
      .slice(0, C.pickPoolGet);
    const getCands = [...playerGets, ...pickGets];
    if (getCands.length === 0) continue;

    for (let ng = 1; ng <= C.maxGive; ng++) {
      for (let nr = 1; nr <= C.maxGet; nr++) {
        for (const give of combos(giveCands, ng)) {
          const gv = sumSorted(give.map((a) => a.value));
          for (const get of combos(getCands, nr)) {
            const rv = sumSorted(get.map((a) => a.value));
            const delta = (rv - gv) / Math.max(rv, gv, 1);
            if (Math.abs(delta) > C.fairTolerance) continue;
            // Picks for picks changes nothing about either lineup; skip it.
            if (!give.some(isPlayer) && !get.some(isPlayer)) continue;

            const giveIds = new Set(give.map((a) => a.id));
            const getIds = new Set(get.map((a) => a.id));
            const myRoster = applyRoster(meTeam, give, get, input.rosterCap, slots);
            const theirRoster = applyRoster(team, get, give, input.rosterCap, slots);
            if (!myRoster || !theirRoster) continue;
            const myAfter = myRoster.after;
            const theirAfter = theirRoster.after;

            const mine = utilityPct(myBefore, myAfter, slots, dynasty, me.strategy);
            const theirs = utilityPct(theirBefore, theirAfter, slots, dynasty, partner.strategy);
            if (theirs.pct < C.partnerMinUtilityPct) continue;

            const edge = vwGap(get) - vwGap(give);
            const kind: 'value' | 'need' | null =
              edge >= C.minEdge && mine.pct >= C.maxValueTradeLoss ? 'value' : mine.pct >= C.minNeedUtilityPct ? 'need' : null;
            if (!kind) continue;

            const score = edge + 2 * mine.pct + theirs.pct - 30 * Math.abs(delta);

            const myNew = mine.lineup.filter((a) => getIds.has(a.id));
            const theirNew = theirs.lineup.filter((a) => giveIds.has(a.id));
            const myLineupPct = 100 * ((lineupValue(myAfter, slots) - me.lineupValue) / Math.max(me.lineupValue, 1));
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
              kind,
              myDrops: myRoster.drops,
              theirDrops: theirRoster.drops,
              forYou: explainFor(base, me, myNew, myLineupPct, myRoster.drops),
              forThem: explainThem(base, partner, theirNew, theirs.pct, dynasty, theirRoster.drops),
            });
          }
        }
      }
    }
  }

  // Best first, but keep the list varied: a few per partner, and no player in too many ideas.
  all.sort(
    (a, b) =>
      b.score - a.score ||
      a.partnerRosterId - b.partnerRosterId ||
      a.give.map((x) => x.id).join().localeCompare(b.give.map((x) => x.id).join()) ||
      a.get.map((x) => x.id).join().localeCompare(b.get.map((x) => x.id).join()),
  );
  const perPartner = new Map<number, number>();
  const perAsset = new Map<string, number>();
  const picked: Suggestion[] = [];
  for (const s of all) {
    if (picked.length >= C.maxSuggestions) break;
    if ((perPartner.get(s.partnerRosterId) ?? 0) >= C.perPartner) continue;
    const ids = [...s.give, ...s.get].map((a) => a.id);
    if (ids.some((id) => (perAsset.get(id) ?? 0) >= C.maxPerAsset)) continue;
    picked.push(s);
    perPartner.set(s.partnerRosterId, (perPartner.get(s.partnerRosterId) ?? 0) + 1);
    for (const id of ids) perAsset.set(id, (perAsset.get(id) ?? 0) + 1);
  }
  return { profiles, suggestions: picked };
}

export type { Position };
