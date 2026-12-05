import { describe, expect, it } from 'vitest';
import { availability, startSit } from '../src/lib/trades/startsit';
import type { Asset } from '../src/lib/trades/types';
import type { Position } from '../src/lib/types';

const P = (id: string, position: Position, xfp: number | null, o: Partial<Asset> = {}): Asset => ({
  id, name: id, position, team: 'X', age: 25, injury: null, value: 1000, tag: null, gap: null, prod_pct: null, value_pct: null,
  games: 10, flags: [], rosterSlot: 'active', xfpPg: xfp, fpPg: xfp, ...o,
});
const SLOTS = ['QB', 'RB', 'WR', 'WR', 'FLEX', 'BN'];

describe('availability', () => {
  it('maps designations', () => {
    expect(availability(null).factor).toBe(1);
    expect(availability('Out').factor).toBe(0);
    expect(availability('Doubtful').factor).toBe(0.25);
    expect(availability('Questionable').factor).toBe(0.9);
  });
});

const ctx = (o: any = {}) => ({ mult: 1, weekMult: 1, trend: null, roleTrend: null, xfpRecent: null, xfpSeason: null, snapRecent: null, snapSeason: null, opp: null, oppRatio: null, sos: null, sosGames: 0, notes: [], ...o });

describe('startSit with context', () => {
  it('prefers a soft matchup and a growing role over a slightly better player in a tough spot', () => {
    const slots = ['RB', 'BN'];
    const tough = P('tough', 'RB', 14, { context: ctx({ weekMult: 0.9, opp: 'JAX', oppRatio: 0.84 }) });
    const soft = P('soft', 'RB', 13, { context: ctx({ weekMult: 1.1, trend: 'rising', opp: 'CAR', oppRatio: 1.2 }) });
    const r = startSit([tough, soft], slots);
    expect(r.slots[0].pick?.asset.id).toBe('soft');
    expect(r.slots[0].pick?.opp).toBe('CAR');
    expect(r.slots[0].pick?.trend).toBe('rising');
  });
  it('still never starts an Out player even with a great matchup', () => {
    const out = P('out', 'RB', 30, { injury: 'Out', context: ctx({ weekMult: 0, opp: 'CAR', oppRatio: 1.3 }) });
    const ok = P('ok', 'RB', 5);
    expect(startSit([out, ok], ['RB', 'BN']).slots[0].pick?.asset.id).toBe('ok');
  });
});

describe('startSit', () => {
  const roster = [P('qb', 'QB', 20), P('rb1', 'RB', 15), P('rb2', 'RB', 12), P('wr1', 'WR', 14), P('wr2', 'WR', 13), P('wr3', 'WR', 12.5), P('wr4', 'WR', 5)];
  it('fills slots from the best available and puts the rest on the bench', () => {
    const r = startSit(roster, SLOTS);
    expect(r.slots.map((s) => s.pick?.asset.id)).toEqual(['qb', 'rb1', 'wr1', 'wr2', 'wr3']);
    expect(r.bench.map((b) => b.asset.id)).toEqual(['rb2', 'wr4'].sort((a, b) => (a === 'rb2' ? -1 : 1)));
  });
  it('never starts a player who is out and finds a replacement for hurt starters', () => {
    const hurt = roster.map((a) => (a.id === 'rb1' ? { ...a, injury: 'Out' } : a));
    const r = startSit(hurt, SLOTS);
    expect(r.slots.find((s) => s.slot === 'RB')?.pick?.asset.id).toBe('rb2');
    expect(r.injured.map((i) => i.asset.id)).toEqual(['rb1']);
    const q = startSit(roster.map((a) => (a.id === 'wr1' ? { ...a, injury: 'Questionable' } : a)), SLOTS);
    expect(q.alerts).toHaveLength(1);
    expect(q.alerts[0].player.asset.id).toBe('wr1');
  });
  it('flags a bench player within 10% of a starter', () => {
    const r = startSit(roster, SLOTS);
    const flexSlot = r.slots.find((s) => s.slot === 'FLEX')!;
    expect(flexSlot.pick?.asset.id).toBe('wr3');
    expect(flexSlot.swap?.asset.id).toBe('rb2');
  });
  it('ignores IR and taxi players', () => {
    const r = startSit([...roster, P('ir', 'QB', 99, { rosterSlot: 'ir' })], SLOTS);
    expect(r.slots[0].pick?.asset.id).toBe('qb');
  });
});
