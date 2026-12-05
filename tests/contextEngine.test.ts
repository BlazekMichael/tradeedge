import { describe, expect, it } from 'vitest';
import { adjustContext } from '../src/lib/context/adjust';
import { evaluateOffer } from '../src/lib/trades/evaluate';
import { buildProfiles } from '../src/lib/trades/profile';
import { effGap, effValue, type Asset, type LeagueInput, type TeamInput } from '../src/lib/trades/types';
import type { Position } from '../src/lib/types';

const A = (id: string, position: Position, value: number, o: Partial<Asset> = {}): Asset => ({
  id, name: id, position, team: 'XXX', age: 26, injury: null, value, tag: 'hold', gap: 0,
  prod_pct: 50, value_pct: 50, games: 10, flags: [], rosterSlot: 'active', ...o,
});
const SLOTS = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'BN', 'BN', 'BN'];
const team = (id: number, isMine = false, extra: Asset[] = []): TeamInput => ({
  rosterId: id, name: `T${id}`, isMine, wins: null, losses: null, ties: null, activeCount: null,
  assets: [A(`t${id}qb`, 'QB', 3000), A(`t${id}rb0`, 'RB', 3000), A(`t${id}rb1`, 'RB', 2500), A(`t${id}wr0`, 'WR', 3000), A(`t${id}wr1`, 'WR', 2800), A(`t${id}wr2`, 'WR', 2500), A(`t${id}te`, 'TE', 2000), ...extra],
});
const league = (mineExtra: Asset[] = [], theirExtra: Asset[] = []): LeagueInput => ({
  dynasty: false, slots: SLOTS, strategyOverride: null, rosterCap: null,
  teams: [team(1, true, mineExtra), team(2, false, theirExtra), team(3), team(4)],
});
const ctx = (o: Partial<ReturnType<typeof adjustContext>> = {}) => ({ ...adjustContext({ position: 'RB', injury: null, dynasty: false, trend: null, upcoming: [] }), ...o });

describe('context in the engine', () => {
  it('effective value and gap follow the multiplier, market value does not', () => {
    const a = A('x', 'RB', 4000, { gap: 10, context: ctx({ mult: 1.2 }) });
    expect(effValue(a)).toBeCloseTo(4800);
    expect(effGap(a)).toBeCloseTo(20);
    expect(a.value).toBe(4000);
    expect(effValue(A('y', 'RB', 4000))).toBe(4000);
    expect(effGap(A('z', 'RB', 1, { gap: null, context: ctx({ mult: 1.2 }) }))).toBeNull();
  });
  it('a hurt or fading starter lowers a roster lineup value', () => {
    const healthy = buildProfiles(league()).profiles.find((p) => p.isMine)!.lineupValue;
    const l = league();
    l.teams[0].assets.find((a) => a.id === 't1rb0')!.context = ctx({ mult: 0.6 });
    expect(buildProfiles(l).profiles.find((p) => p.isMine)!.lineupValue).toBeLessThan(healthy);
  });
  it('the same deal is better for me when the player I get has a growing role, and says why', () => {
    const plain = league([], [A('target', 'RB', 3500)]);
    const rising = league([], [A('target', 'RB', 3500, { context: ctx({ mult: 1.2, trend: 'rising', notes: ['Role growing: 68% of snaps lately vs 40% on the season.'] }) })]);
    const a = evaluateOffer(plain, 2, ['t1rb1'], ['target']).suggestion!;
    const b = evaluateOffer(rising, 2, ['t1rb1'], ['target']).suggestion!;
    expect(b.myUtilityPct).toBeGreaterThan(a.myUtilityPct);
    expect(b.deltaPct).toBe(a.deltaPct);
    expect(b.forYou.join(' ')).toContain('Role growing');
    expect(a.forYou.join(' ')).not.toContain('Role growing');
  });
  it('a tough-schedule target is worth less to me than the same player with a soft one', () => {
    const tough = league([], [A('target', 'RB', 3500, { context: ctx({ mult: 0.9 }) })]);
    const soft = league([], [A('target', 'RB', 3500, { context: ctx({ mult: 1.1 }) })]);
    expect(evaluateOffer(soft, 2, ['t1rb1'], ['target']).suggestion!.myUtilityPct).toBeGreaterThan(evaluateOffer(tough, 2, ['t1rb1'], ['target']).suggestion!.myUtilityPct);
  });
});
