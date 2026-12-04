import { describe, expect, it } from 'vitest';
import { judgeTrade, parseTrades, sideValue } from '../src/lib/trades/transactions';
import type { SleeperTransaction } from '../src/lib/sources/sleeper';

const tx = (o: Partial<SleeperTransaction>): SleeperTransaction => ({
  transaction_id: 't1', type: 'trade', status: 'complete', leg: 3, created: 1_700_000_000_000, roster_ids: [1, 2],
  adds: { a: 1, b: 1, c: 2 }, drops: { a: 2, b: 2, c: 1 }, draft_picks: [], ...o,
});

describe('parseTrades', () => {
  it('lists what each roster received, players and picks', () => {
    const [t] = parseTrades([tx({ draft_picks: [{ season: '2027', round: 2, roster_id: 3, previous_owner_id: 2, owner_id: 1 }] })]);
    expect(t.sides).toEqual([
      { rosterId: 1, players: ['a', 'b'], picks: [{ season: 2027, round: 2, originalRosterId: 3 }] },
      { rosterId: 2, players: ['c'], picks: [] },
    ]);
  });
  it('keeps only completed trades, newest first, and skips empty ones', () => {
    const r = parseTrades([
      tx({ transaction_id: 'old', created: 1 }),
      tx({ transaction_id: 'new', created: 5 }),
      tx({ transaction_id: 'w', type: 'waiver' }),
      tx({ transaction_id: 'f', status: 'failed' }),
      tx({ transaction_id: 'empty', adds: null, draft_picks: [] }),
    ]);
    expect(r.map((x) => x.id)).toEqual(['new', 'old']);
  });
});

describe('sideValue and judgeTrade', () => {
  const side = { rosterId: 1, players: ['a', 'b', 'x'], picks: [{ season: 2027, round: 1, originalRosterId: 4 }] };
  it('sums known values and counts the rest as unknown', () => {
    const r = sideValue(side, new Map([['a', 3000], ['b', 1000]]), new Map());
    expect(r.unknown).toBe(2);
    expect(r.value).toBeGreaterThan(3000);
    expect(r.value).toBeLessThanOrEqual(4000);
    expect(sideValue(side, new Map([['a', 1000]]), new Map([['pk2027r1o4', 2000]])).unknown).toBe(2);
  });
  it('names a winner only when the margin is clear', () => {
    expect(judgeTrade([{ rosterId: 1, value: 5000 }, { rosterId: 2, value: 3000 }])).toEqual({ winner: 1, marginPct: 40 });
    expect(judgeTrade([{ rosterId: 1, value: 5000 }, { rosterId: 2, value: 4900 }]).winner).toBeNull();
    expect(judgeTrade([]).winner).toBeNull();
  });
});
