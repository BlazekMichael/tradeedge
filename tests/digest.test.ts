import { describe, expect, it } from 'vitest';
import { buildDigest, digestHasNews, pickBaseline, shouldSnapshot, toSnapshotPlayers, type RosterNow, type Snapshot } from '../src/lib/digest';
import { cardHeight, fitText, signed, CARD, type CardData } from '../src/components/share/card';
import { rowOf, toCardData } from '../src/components/share/data';
import type { Asset } from '../src/lib/trades/types';

const now = new Date('2026-12-10T12:00:00Z');
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const P = (id: string, tag: string | null, value: number, position = 'WR'): RosterNow => ({ id, name: `Name ${id}`, position, tag, value });

describe('snapshot timing', () => {
  it('snapshots when there is none or the newest is 6+ days old', () => {
    expect(shouldSnapshot(null, now)).toBe(true);
    expect(shouldSnapshot(daysAgo(2), now)).toBe(false);
    expect(shouldSnapshot(daysAgo(6), now)).toBe(true);
  });
  it('uses the newest snapshot that is at least 5 days old as the baseline', () => {
    const s = (d: number): Snapshot => ({ taken_at: daysAgo(d), players: {} });
    expect(pickBaseline([s(1), s(8), s(15)], now)?.taken_at).toBe(daysAgo(8));
    expect(pickBaseline([s(1), s(3)], now)).toBeNull();
    expect(pickBaseline([], now)).toBeNull();
  });
});

describe('buildDigest', () => {
  const baseline: Snapshot = {
    taken_at: daysAgo(7),
    players: toSnapshotPlayers([P('a', 'hold', 5000), P('b', 'buy', 3000), P('c', 'strong_sell', 4000), P('d', 'hold', 300)]),
  };

  it('reports players who became buys or sells, and ones new to the roster', () => {
    const d = buildDigest([P('a', 'strong_buy', 5000), P('b', 'buy', 3000), P('c', 'sell', 4000), P('e', 'sell', 2000)], baseline, null);
    const flags = d.newFlags.map((f) => `${f.id}:${f.direction}:${f.newToRoster}`);
    expect(flags).toContain('a:buy:false'); // hold -> strong buy
    expect(flags).toContain('e:sell:true'); // new to the roster, already a sell
    expect(flags.some((f) => f.startsWith('b:'))).toBe(false); // was a buy, still a buy
    expect(flags.some((f) => f.startsWith('c:'))).toBe(false); // strong sell -> sell is the same direction
    expect(d.source).toBe('snapshot');
  });

  it('finds the biggest movers from the snapshot and ignores cheap or small moves', () => {
    const d = buildDigest([P('a', null, 6000), P('b', null, 2400), P('c', null, 4100), P('d', null, 1500)], baseline, null);
    expect(d.risers.map((m) => m.id)).toEqual(['a']); // +20%
    expect(d.fallers.map((m) => m.id)).toEqual(['b']); // -20%
    // c moved 2.5%; d was only worth 300 before, below the floor
  });

  it('prefers FantasyCalc history for value moves, and still needs a snapshot for flags', () => {
    const history = { asOf: daysAgo(7), values: new Map([['a', 4000]]) };
    const d = buildDigest([P('a', 'buy', 5000)], null, history);
    expect(d.source).toBe('history');
    expect(d.risers[0]).toMatchObject({ id: 'a', from: 4000, to: 5000, pct: 25 });
    expect(d.newFlags).toEqual([]);
  });

  it('is empty and says so when there is nothing to compare', () => {
    const d = buildDigest([P('a', 'buy', 5000)], null, null);
    expect(d.source).toBe('none');
    expect(digestHasNews(d)).toBe(false);
  });
});

const asset = (o: Partial<Asset>): Asset => ({
  id: 'x', name: 'Test Player', position: 'WR', team: 'DAL', age: 24.6, injury: null, value: 5000, tag: null, gap: 0,
  prod_pct: 50, value_pct: 50, games: 10, flags: [], ...o,
});

describe('share card helpers', () => {
  it('describes players and picks', () => {
    expect(rowOf(asset({}))).toEqual({ name: 'Test Player', meta: 'WR · DAL · 25y', value: 5000 });
    expect(rowOf(asset({ position: 'PICK', team: null, age: null, name: '2027 1st' })).meta).toBe('Draft pick');
    expect(rowOf(asset({ team: null, age: null })).meta).toBe('WR · FA');
  });
  it('labels the kind and copies the numbers', () => {
    const c = toCardData({ partnerName: 'Rival', give: [asset({})], get: [asset({ id: 'y' })], deltaPct: 3.2, kind: 'target' });
    expect(c).toMatchObject({ partner: 'Rival', deltaPct: 3.2, kind: 'Target' });
    expect(c.give).toHaveLength(1);
  });
  it('sizes the card from the number of rows', () => {
    const base: CardData = { partner: 'x', give: [], get: [], deltaPct: 0, kind: 'k' };
    const one = cardHeight({ ...base, give: [rowOf(asset({}))], get: [rowOf(asset({}))] });
    const three = cardHeight({ ...base, give: [rowOf(asset({})), rowOf(asset({})), rowOf(asset({}))], get: [rowOf(asset({}))] });
    expect(three - one).toBe(2 * CARD.row);
  });
  it('shortens text that does not fit and leaves short text alone', () => {
    const measure = (s: string) => s.length * 5;
    expect(fitText(measure, 'Short', 100)).toBe('Short');
    const cut = fitText(measure, 'A very long player name indeed', 60);
    expect(cut.endsWith('...')).toBe(true);
    expect(measure(cut)).toBeLessThanOrEqual(60);
  });
  it('formats the market gap with a sign', () => {
    expect(signed(3.24)).toBe('+3.2%');
    expect(signed(-1)).toBe('-1.0%');
    expect(signed(0)).toBe('0.0%');
  });
});
