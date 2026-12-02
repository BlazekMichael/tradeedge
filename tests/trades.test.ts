import { describe, expect, it } from 'vitest';
import { bestLineup } from '../src/lib/trades/lineup';
import { buildProfiles } from '../src/lib/trades/profile';
import { suggestTrades } from '../src/lib/trades/engine';
import type { Asset, LeagueInput, TeamInput } from '../src/lib/trades/types';
import type { Position } from '../src/lib/types';

let n = 0;
const A = (id: string, position: Position, value: number, o: Partial<Asset> = {}): Asset => ({
  id, name: id, position, team: 'XXX', age: 26, injury: null, value, tag: 'hold', gap: 0,
  prod_pct: 50, value_pct: 50, games: 10, flags: [], ...o, ...(n++ >= 0 ? {} : {}),
});

const SLOTS = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'BN', 'BN', 'BN'];

/** A balanced filler team: QB, 3 RB, 3 WR, 1 TE with given base values. */
function team(rosterId: number, name: string, vals: { qb?: number; rb?: number[]; wr?: number[]; te?: number }, extra: Asset[] = [], isMine = false): TeamInput {
  const p = `t${rosterId}`;
  const rb = vals.rb ?? [3000, 2500, 2000];
  const wr = vals.wr ?? [3000, 2500, 2000];
  return {
    rosterId, name, isMine, wins: null, losses: null, ties: null,
    assets: [
      A(`${p}qb`, 'QB', vals.qb ?? 3000),
      ...rb.map((v, i) => A(`${p}rb${i}`, 'RB', v)),
      ...wr.map((v, i) => A(`${p}wr${i}`, 'WR', v)),
      A(`${p}te`, 'TE', vals.te ?? 2000),
      ...extra,
    ],
  };
}

/**
 * Me (1): deep at WR, one overvalued WR ("sellWR"), thin at RB.
 * Team 2: strong RBs including an undervalued one ("buyRB"), thin at WR.
 * Teams 3-6: ordinary.
 */
function scenario(over: { sellTag?: string; buyValue?: number; partnerWr?: number[] } = {}): LeagueInput {
  const me = team(1, 'Me', { rb: [1500, 1200, 1000], wr: [6000, 5000, 4800] }, [], true);
  me.assets[4] = A('sellWR', 'WR', 6000, { tag: over.sellTag ?? 'strong_sell', gap: -40, prod_pct: 45, value_pct: 85 });
  const t2 = team(2, 'Rival', { rb: [5800, 4000, 3500], wr: over.partnerWr ?? [1200, 1000, 900] });
  t2.assets[1] = A('buyRB', 'RB', over.buyValue ?? 5800, { tag: 'strong_buy', gap: 40, prod_pct: 88, value_pct: 48 });
  return {
    dynasty: false, slots: SLOTS, strategyOverride: null,
    teams: [me, t2, team(3, 'C', {}), team(4, 'D', {}), team(5, 'E', {}), team(6, 'F', {})],
  };
}

describe('bestLineup', () => {
  const pool = [A('qb1', 'QB', 9000), A('qb2', 'QB', 8000), A('rb1', 'RB', 7000), A('wr1', 'WR', 6000), A('wr2', 'WR', 5000), A('te1', 'TE', 4000), A('rb2', 'RB', 3000)];
  it('fills strict slots first, then flex with the best leftover', () => {
    const ids = bestLineup(pool, ['QB', 'RB', 'WR', 'WR', 'TE', 'FLEX']).map((a) => a.id).sort();
    expect(ids).toEqual(['qb1', 'rb1', 'rb2', 'te1', 'wr1', 'wr2']); // rb2 is the FLEX
  });
  it('SUPER_FLEX takes the second QB', () => {
    const ids = bestLineup(pool, ['QB', 'RB', 'WR', 'TE', 'SUPER_FLEX']).map((a) => a.id);
    expect(ids).toContain('qb2');
  });
  it('ignores bench, kicker and defense slots and handles short rosters', () => {
    expect(bestLineup(pool, ['QB', 'K', 'DEF', 'BN', 'IR'])).toHaveLength(1);
    expect(bestLineup([], ['QB', 'RB'])).toEqual([]);
  });
});

describe('buildProfiles', () => {
  it('flags needs and spare depth, and ranks by lineup strength', () => {
    const { profiles } = buildProfiles(scenario());
    const me = profiles.find((p) => p.isMine)!;
    const rival = profiles.find((p) => p.rosterId === 2)!;
    expect(me.needs).toContain('RB');
    expect(rival.needs).toContain('WR');
    expect(profiles.map((p) => p.rank).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(profiles.filter((p) => p.strategyAuto === 'contender')).toHaveLength(2);
    expect(profiles.filter((p) => p.strategyAuto === 'rebuilder')).toHaveLength(2);
  });
  it('a manual strategy applies to my team only', () => {
    const input = scenario();
    input.strategyOverride = 'rebuilder';
    const { profiles } = buildProfiles(input);
    expect(profiles.find((p) => p.isMine)!.strategy).toBe('rebuilder');
    expect(profiles.filter((p) => !p.isMine).every((p) => p.strategy === p.strategyAuto)).toBe(true);
  });
  it('redraft standings feed the ranking', () => {
    const without = buildProfiles(scenario()).profiles.find((p) => p.rosterId === 6)!;
    const input = scenario();
    input.teams.forEach((t) => { t.wins = t.rosterId === 6 ? 10 : 0; t.losses = t.rosterId === 6 ? 0 : 10; });
    const withRecord = buildProfiles(input).profiles.find((p) => p.rosterId === 6)!;
    expect(withRecord.rank).toBeLessThan(without.rank);
  });
  it('dynasty ignores the record', () => {
    const a = scenario();
    a.dynasty = true;
    const base = buildProfiles(a).profiles.map((p) => p.rank);
    a.teams.forEach((t) => { t.wins = t.rosterId === 6 ? 10 : 0; t.losses = t.rosterId === 6 ? 0 : 10; });
    expect(buildProfiles(a).profiles.map((p) => p.rank)).toEqual(base);
  });
});

describe('suggestTrades', () => {
  it('finds the sell-high WR for buy-low RB swap, with reasons for both sides', () => {
    const { suggestions } = suggestTrades(scenario());
    const s = suggestions.find((x) => x.partnerRosterId === 2 && x.give.some((a) => a.id === 'sellWR') && x.get.some((a) => a.id === 'buyRB'));
    expect(s).toBeDefined();
    expect(s!.kind).toBe('value');
    expect(s!.edge).toBeGreaterThan(60);
    expect(Math.abs(s!.deltaPct)).toBeLessThanOrEqual(10);
    expect(s!.forYou.join(' ')).toMatch(/Sell high on sellWR/);
    expect(s!.forYou.join(' ')).toMatch(/Buy low on buyRB/);
    expect(s!.forThem.join(' ')).toMatch(/need at WR|start for them/);
  });
  it('never gives away an elite core player', () => {
    const { suggestions } = suggestTrades(scenario({ sellTag: 'elite_core' }));
    expect(suggestions.some((x) => x.give.some((a) => a.id === 'sellWR'))).toBe(false);
  });
  it('rejects trades that are lopsided on market value', () => {
    const { suggestions } = suggestTrades(scenario({ buyValue: 9500 }));
    expect(suggestions.some((x) => x.give.length === 1 && x.get.length === 1 && x.give[0].id === 'sellWR' && x.get[0].id === 'buyRB')).toBe(false);
  });
  it('rejects trades that leave the partner worse off by their own strategy', () => {
    // Their WR group is already stronger than the incoming WR, and they would lose a starting RB.
    const { suggestions } = suggestTrades(scenario({ partnerWr: [7000, 6800, 6500] }));
    expect(suggestions.some((x) => x.partnerRosterId === 2 && x.give.some((a) => a.id === 'sellWR') && x.get.some((a) => a.id === 'buyRB'))).toBe(false);
  });
  it('is deterministic and respects the caps', () => {
    const a = suggestTrades(scenario());
    const b = suggestTrades(scenario());
    expect(a.suggestions.map((s) => s.score)).toEqual(b.suggestions.map((s) => s.score));
    expect(a.suggestions.length).toBeLessThanOrEqual(12);
    const per = new Map<number, number>();
    for (const s of a.suggestions) per.set(s.partnerRosterId, (per.get(s.partnerRosterId) ?? 0) + 1);
    expect(Math.max(0, ...per.values())).toBeLessThanOrEqual(3);
  });
  it('returns nothing when there is nothing to sell or no team is mine', () => {
    const input = scenario();
    input.teams[0].assets = input.teams[0].assets.map((a) => ({ ...a, tag: 'hold' }));
    expect(suggestTrades(input).suggestions.filter((s) => s.give.some((a) => a.tag === 'strong_sell'))).toEqual([]);
    const none = scenario();
    none.teams.forEach((t) => (t.isMine = false));
    expect(suggestTrades(none).suggestions).toEqual([]);
  });
  it('stays fast on a full 12-team league', () => {
    const teams: TeamInput[] = [];
    for (let i = 1; i <= 12; i++) {
      const extra = Array.from({ length: 10 }, (_, k) =>
        A(`x${i}_${k}`, (['RB', 'WR', 'TE', 'QB'] as Position[])[k % 4], 1500 + ((i * 131 + k * 977) % 4000),
          { tag: k % 3 === 0 ? 'strong_buy' : k % 3 === 1 ? 'sell' : 'hold', gap: k % 3 === 0 ? 35 : k % 3 === 1 ? -20 : 0 }));
      teams.push(team(i, `T${i}`, { rb: [4000 - i * 100, 3000, 2000], wr: [4200 - i * 90, 3100, 2100] }, extra, i === 1));
    }
    const t0 = Date.now();
    const r = suggestTrades({ dynasty: true, slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'WR', 'TE', 'FLEX', 'FLEX', 'SUPER_FLEX', 'BN'], strategyOverride: null, teams });
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(r.profiles).toHaveLength(12);
  });
});
