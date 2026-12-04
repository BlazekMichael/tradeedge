import { describe, expect, it } from 'vitest';
import { shopAsset } from '../src/lib/trades/shop';
import { draftSeason, draftTargets, rankRookies, type Rookie } from '../src/lib/trades/rookies';
import type { Asset, LeagueInput, TeamInput } from '../src/lib/trades/types';
import type { Position } from '../src/lib/types';

const A = (id: string, position: Position, value: number, o: Partial<Asset> = {}): Asset => ({
  id, name: id, position, team: 'XXX', age: 26, injury: null, value, tag: 'hold', gap: 0,
  prod_pct: 50, value_pct: 50, games: 10, flags: [], rosterSlot: 'active', ...o,
});
const SLOTS = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'BN', 'BN', 'BN'];
function team(id: number, wr: number[], isMine = false): TeamInput {
  const p = `t${id}`;
  return {
    rosterId: id, name: `T${id}`, isMine, wins: null, losses: null, ties: null, activeCount: null,
    assets: [A(`${p}qb`, 'QB', 3000), A(`${p}rb0`, 'RB', 3000), A(`${p}rb1`, 'RB', 2500), A(`${p}rb2`, 'RB', 2000), ...wr.map((v, i) => A(`${p}wr${i}`, 'WR', v)), A(`${p}te`, 'TE', 2000)],
  };
}
const league = (): LeagueInput => ({
  dynasty: false, slots: SLOTS, strategyOverride: null, rosterCap: null,
  teams: [team(1, [4800, 4500, 4000], true), team(2, [1500, 1400, 1200]), team(3, [3000, 2500, 2000]), team(4, [3000, 2500, 2000]), team(5, [3000, 2500, 2000]), team(6, [3000, 2500, 2000])],
});

describe('shopAsset', () => {
  it('only offers fair deals for my own player', () => {
    const r = shopAsset(league(), 't1wr2');
    expect(r.asset?.id).toBe('t1wr2');
    for (const o of r.offers) {
      expect(o.give.map((a) => a.id)).toEqual(['t1wr2']);
      expect(o.partnerRosterId).not.toBe(1);
      expect(Math.abs(o.deltaPct)).toBeLessThanOrEqual(10.01);
    }
    expect(r.offers.length).toBeLessThanOrEqual(5);
    expect(new Set(r.offers.map((o) => o.partnerRosterId)).size).toBe(r.offers.length);
  });
  it('is deterministic and rejects players that are not mine', () => {
    const a = shopAsset(league(), 't1wr2').offers.map((o) => o.get.map((x) => x.id).join());
    expect(shopAsset(league(), 't1wr2').offers.map((o) => o.get.map((x) => x.id).join())).toEqual(a);
    expect(shopAsset(league(), 't2wr0')).toMatchObject({ problem: 'not_mine', offers: [] });
  });
});

const R = (id: string, value: number, rostered = false): Rookie => ({ id, name: id, position: 'WR', team: null, value, tag: null, gap: null, rostered });
const pick = (round: number, slot: number): Asset => A(`pk${round}`, 'PICK' as any, 100, { name: `2027 ${round}.${slot}`, pick: { season: 2027, round, slot, originalRosterId: 1 } });

describe('rookie draft helper', () => {
  const rookies = [R('a', 900), R('b', 800), R('c', 700), R('d', 600), R('e', 500), R('f', 400, true)];
  it('ranks by value', () => expect(rankRookies(rookies).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']));
  it('maps picks to the best player likely left, skipping rostered rookies', () => {
    const t = draftTargets(rookies, [pick(2, 1), pick(1, 2)], 4);
    expect(t.map((x) => x.overall)).toEqual([2, 5]);
    expect(t[0].best?.id).toBe('b');
    expect(t[0].alternates.map((r) => r.id)).toEqual(['c', 'd']);
    expect(t[1].best?.id).toBe('e');
    expect(t[1].alternates).toEqual([]);
  });
  it('finds the draft class', () => {
    expect(draftSeason([pick(1, 1)])).toBe(2027);
    expect(draftSeason([])).toBeNull();
  });
});
