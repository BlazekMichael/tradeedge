import { describe, expect, it } from 'vitest';
import { evaluateOffer, verdictFor } from '../src/lib/trades/evaluate';
import type { Asset, LeagueInput, TeamInput } from '../src/lib/trades/types';
import type { Position } from '../src/lib/types';

const A = (id: string, position: Position, value: number, o: Partial<Asset> = {}): Asset => ({
  id, name: id, position, team: 'XXX', age: 26, injury: null, value, tag: 'hold', gap: 0,
  prod_pct: 50, value_pct: 50, games: 10, flags: [], rosterSlot: 'active', ...o,
});
const SLOTS = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'BN', 'BN', 'BN'];
function team(id: number, wr: number[], isMine = false): TeamInput {
  const p = `t${id}`;
  return { rosterId: id, name: `T${id}`, isMine, wins: null, losses: null, ties: null, activeCount: null,
    assets: [A(`${p}qb`, 'QB', 3000), A(`${p}rb0`, 'RB', 3000), A(`${p}rb1`, 'RB', 2500), A(`${p}rb2`, 'RB', 2000), ...wr.map((v, i) => A(`${p}wr${i}`, 'WR', v)), A(`${p}te`, 'TE', 2000)] };
}
const league = (): LeagueInput => ({
  dynasty: false, slots: SLOTS, strategyOverride: null, rosterCap: null,
  teams: [team(1, [4800, 4500, 4000], true), team(2, [5000, 1500, 1200]), team(3, [3000, 2500, 2000]), team(4, [3000, 2500, 2000]), team(5, [3000, 2500, 2000]), team(6, [3000, 2500, 2000])],
});

describe('verdictFor', () => {
  it('rates by lineup gain and market value', () => {
    expect(verdictFor(0, 4)).toBe('great');
    expect(verdictFor(-8, 1)).toBe('good');
    expect(verdictFor(2, -1)).toBe('fair');
    expect(verdictFor(-25, -5)).toBe('poor');
  });
});

describe('evaluateOffer', () => {
  it('grades a lopsided offer as poor and offers acceptable counters', () => {
    const r = evaluateOffer(league(), 2, ['t1wr0', 't1wr1'], ['t2wr1']);
    expect(r.suggestion?.kind).toBe('offer');
    expect(r.verdict).toBe('poor');
    expect(r.theyMayAccept).toBe(false);
    for (const c of r.counters) {
      expect(Math.abs(c.deltaPct)).toBeLessThanOrEqual(10.05);
      expect(c.partnerRosterId).toBe(2);
    }
  });
  it('rejects ids that are not on the right rosters', () => {
    expect(evaluateOffer(league(), 2, ['t2wr0'], ['t2wr1']).problem).toBe('bad_input');
    expect(evaluateOffer(league(), 1, ['t1wr0'], ['t1wr1']).problem).toBe('bad_input');
    expect(evaluateOffer(league(), 2, [], ['t2wr1']).problem).toBe('bad_input');
  });
  it('is deterministic', () => {
    const k = () => evaluateOffer(league(), 2, ['t1wr2'], ['t2wr0']).counters.map((c) => c.give.map((a) => a.id) + '>' + c.get.map((a) => a.id));
    expect(k()).toEqual(k());
  });
});
