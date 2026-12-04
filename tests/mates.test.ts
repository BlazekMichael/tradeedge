import { describe, expect, it } from 'vitest';
import { fitWith, rankMates } from '../src/lib/trades/mates';
import { historyEntry } from '../src/lib/trades/history';
import type { Asset, TeamProfile } from '../src/lib/trades/types';
import type { Position } from '../src/lib/types';

const T = (rosterId: number, o: Partial<TeamProfile>): TeamProfile => ({
  rosterId, name: `T${rosterId}`, isMine: false, lineupIds: [], lineupValue: 0, futureValue: 0, ageAvg: null, rank: rosterId,
  strategy: 'fringe', strategyAuto: 'fringe', needs: [], surplus: [], posStrength: { QB: 0, RB: 0, WR: 0, TE: 0 }, ...o,
});

describe('league mates fit', () => {
  const me = T(1, { isMine: true, needs: ['RB'] as Position[], surplus: ['WR'] as Position[] });
  it('counts matches both ways with a bonus', () => {
    expect(fitWith(me, T(2, { needs: ['WR'], surplus: ['RB'] }))).toEqual({ theyCanHelp: ['RB'], iCanHelp: ['WR'], score: 3 });
    expect(fitWith(me, T(3, { needs: ['QB'], surplus: ['RB'] })).score).toBe(1);
    expect(fitWith(me, T(4, {})).score).toBe(0);
  });
  it('ranks best fit first, then by rank', () => {
    const order = rankMates([me, T(4, {}), T(2, { needs: ['WR'], surplus: ['RB'] }), T(3, {})]).map((x) => x.team.rosterId);
    expect(order).toEqual([2, 3, 4]);
  });
});

const A = (id: string, value: number): Asset => ({ id, name: id, position: 'WR', team: null, age: 25, injury: null, value, tag: null, gap: null, prod_pct: null, value_pct: null, games: null, flags: [] });
describe('trade history', () => {
  const row = { give_ids: ['a'], get_ids: ['b'], snapshot: { values: { a: 1000, b: 1000 } } };
  it('says better, worse or steady by how the gap moved', () => {
    const m = (a: number, b: number) => new Map([['a', A('a', a)], ['b', A('b', b)]]);
    expect(historyEntry(row, m(1000, 1300)).aging).toBe('better');
    expect(historyEntry(row, m(1300, 1000)).aging).toBe('worse');
    expect(historyEntry(row, m(1000, 1020)).aging).toBe('steady');
  });
  it('is unknown without a snapshot or when a player left every roster', () => {
    expect(historyEntry({ ...row, snapshot: null }, new Map([['a', A('a', 1)], ['b', A('b', 1)]])).aging).toBe('unknown');
    expect(historyEntry(row, new Map([['a', A('a', 1)]])).aging).toBe('unknown');
  });
});
