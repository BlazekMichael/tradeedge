import { WAIVER_CONFIG as W } from './config';
import { applyRoster, contextLines, utilityPct } from './engine';
import { lineupValue } from './lineup';
import { buildProfiles } from './profile';
import { isPlayer, type Asset, type LeagueInput } from './types';

export type WaiverKind = 'starter' | 'stash' | 'depth';

export interface WaiverPick {
  player: Asset;
  kind: WaiverKind;
  score: number;
  /** Percent change in your team value (by your outlook) from adding him and releasing the drop. */
  utilityPct: number;
  /** Null when you have an open roster spot. */
  drop: Asset | null;
  reasons: string[];
}

const BUY = ['buy', 'strong_buy'];

/**
 * Ranks unrostered players by what they add to MY team: a spot in the best lineup, production the market
 * underprices (worth stashing), or depth at a position of need. If the roster is full, the cheapest
 * releasable bench player is named, and his loss counts against the pickup. Pure function of its inputs.
 */
export function rankWaivers(input: LeagueInput, freeAgents: Asset[]): WaiverPick[] {
  const { profiles } = buildProfiles(input);
  const meTeam = input.teams.find((t) => t.isMine);
  const me = profiles.find((p) => p.isMine);
  if (!meTeam || !me) return [];

  const rostered = new Set(input.teams.flatMap((t) => t.assets.map((a) => a.id)));
  const before = { lineup: me.lineupValue, future: me.futureValue };
  const out: WaiverPick[] = [];

  for (const fa of freeAgents) {
    if (!isPlayer(fa) || rostered.has(fa.id) || fa.value <= 0) continue;
    const res = applyRoster(meTeam, [], [fa], input.rosterCap, input.slots);
    if (!res) continue;
    const u = utilityPct(before, res.after, input.slots, input.dynasty, me.strategy);
    const starts = u.lineup.some((a) => a.id === fa.id);
    const isBuy = !!fa.tag && BUY.includes(fa.tag);
    const fillsNeed = me.needs.includes(fa.position);

    const bonus = (fa.tag === 'strong_buy' ? W.strongBuyBonus : fa.tag === 'buy' ? W.buyBonus : 0) + (fillsNeed ? W.needBonus : 0);
    if (u.pct < W.minUtilityPct && !isBuy) continue;
    const ctxBonus = ((fa.context?.mult ?? 1) - 1) * W.contextWeight;
    const score = u.pct + bonus + ctxBonus;

    const reasons: string[] = [];
    if (starts) {
      const gain = 100 * ((lineupValue(res.after, input.slots) - me.lineupValue) / Math.max(me.lineupValue, 1));
      reasons.push(`Would start for you: your best lineup improves about ${gain.toFixed(1)}%.`);
    }
    if (isBuy && fa.prod_pct != null && fa.value_pct != null) {
      reasons.push(`Production ranks ${Math.round(fa.prod_pct)}th percentile but market value only ${Math.round(fa.value_pct)}th: the market is slow on him.`);
    }
    if (fillsNeed) reasons.push(`Adds depth at ${fa.position}, a position where you are below the league.`);
    if (res.drops.length) reasons.push(`Your roster is full, so ${res.drops.map((a) => a.name).join(' and ')} would be released.`);
    if (fa.flags.includes('low_sample')) reasons.push('Small sample of games, so treat the numbers with care.');
    reasons.push(...contextLines([fa], '').map((x) => x.replace(`${fa.name}: `, '')));
    if (fa.injury && !fa.context?.notes.some((n) => n.startsWith('Listed'))) reasons.push(`Listed as ${fa.injury}.`);
    if (reasons.length === 0) reasons.push('Modest upgrade to your depth.');

    out.push({
      player: fa,
      kind: starts ? 'starter' : isBuy ? 'stash' : 'depth',
      score: Math.round(score * 100) / 100,
      utilityPct: Math.round(u.pct * 100) / 100,
      drop: res.drops[0] ?? null,
      reasons,
    });
  }
  out.sort((a, b) => b.score - a.score || b.player.value - a.player.value || a.player.id.localeCompare(b.player.id));
  return out.slice(0, W.maxResults);
}
