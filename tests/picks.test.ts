import { describe, expect, it } from 'vitest';
import { applyRoster, suggestTrades } from '../src/lib/trades/engine';
import { buildPickValuer, makePickAssets, parsePickName, projectedSlots } from '../src/lib/trades/picks';
import type { Asset, LeagueInput, TeamInput } from '../src/lib/trades/types';
import { isPlayer } from '../src/lib/trades/types';
import type { Position } from '../src/lib/types';

const A = (id: string, position: Position, value: number, o: Partial<Asset> = {}): Asset => ({
  id, name: id, position, team: 'XXX', age: 26, injury: null, value, tag: 'hold', gap: 0,
  prod_pct: 50, value_pct: 50, games: 10, flags: [], rosterSlot: 'active', ...o,
});
const PICK = (id: string, value: number, round = 1, slot = 3): Asset => ({
  id, name: id, position: 'PICK', team: null, age: null, injury: null, value, tag: null, gap: null,
  prod_pct: null, value_pct: null, games: null, flags: [],
  pick: { season: 2027, round, slot, originalRosterId: 1 },
});

describe('parsePickName', () => {
  it('reads slot, tier and plain forms', () => {
    expect(parsePickName('2026 Pick 1.05')).toEqual({ season: 2026, round: 1, slot: 5, tier: null });
    expect(parsePickName('2027 Mid 2nd')).toEqual({ season: 2027, round: 2, slot: null, tier: 'mid' });
    expect(parsePickName('2028 early 1st')).toEqual({ season: 2028, round: 1, slot: null, tier: 'early' });
    expect(parsePickName('2028 3rd')).toEqual({ season: 2028, round: 3, slot: null, tier: null });
  });
  it('ignores names it does not understand', () => {
    expect(parsePickName('Justin Jefferson')).toBeNull();
    expect(parsePickName('Future 1st')).toBeNull();
  });
});

describe('buildPickValuer', () => {
  it('uses exact slots and scales slots for other league sizes', () => {
    const v = buildPickValuer([
      { name: '2026 Pick 1.01', value: 9000 },
      { name: '2026 Pick 1.06', value: 6000 },
      { name: '2026 Pick 1.12', value: 4000 },
    ]);
    expect(v(2026, 1, 6, 12)).toBe(6000);
    expect(v(2026, 1, 1, 12)).toBe(9000);
    expect(v(2026, 1, 8, 16)).toBe(6000); // slot 8 of 16 is mid-round, like 6 of 12
    expect(v(2026, 2, 1, 12)).toBeNull();
  });
  it('falls back from tier to plain round value', () => {
    const v = buildPickValuer([
      { name: '2027 Early 1st', value: 7000 },
      { name: '2027 Mid 1st', value: 5000 },
      { name: '2027 Late 1st', value: 3500 },
      { name: '2027 2nd', value: 2000 },
    ]);
    expect(v(2027, 1, 2, 12)).toBe(7000);
    expect(v(2027, 1, 6, 12)).toBe(5000);
    expect(v(2027, 1, 11, 12)).toBe(3500);
    expect(v(2027, 2, 4, 12)).toBe(2000);
  });
});

describe('projected slots and ownership', () => {
  it('gives the weakest lineup the first pick', () => {
    const m = projectedSlots([{ rosterId: 1, lineup: 900 }, { rosterId: 2, lineup: 300 }, { rosterId: 3, lineup: 600 }]);
    expect([m.get(2), m.get(3), m.get(1)]).toEqual([1, 2, 3]);
  });
  it('assigns traded picks to the new owner and names the original team', () => {
    const out = makePickAssets({
      picks: [
        { season: 2027, round: 1, original_roster_id: 1, current_roster_id: 1 },
        { season: 2027, round: 1, original_roster_id: 2, current_roster_id: 1 },
        { season: 2027, round: 9, original_roster_id: 2, current_roster_id: 2 },
      ],
      nameOf: (id) => `Team${id}`,
      slotOf: new Map([[1, 3], [2, 1]]),
      numTeams: 3,
      valuer: buildPickValuer([{ name: '2027 Early 1st', value: 5000 }, { name: '2027 Late 1st', value: 3000 }]),
    });
    const mine = out.get(1)!;
    expect(mine.map((a) => a.name).sort()).toEqual(['2027 1st', '2027 1st via Team2']);
    expect(out.get(2)).toBeUndefined(); // the 9th round has no value, so it is left out
    expect(mine.find((a) => a.name.includes('via'))!.value).toBe(5000); // team 2 is the weakest, picks first
  });
});

describe('applyRoster', () => {
  const lineupSlots = ['QB', 'RB', 'WR'];
  const mk = (n: number): TeamInput => ({
    rosterId: 1, name: 'T', isMine: true, wins: null, losses: null, ties: null, activeCount: n,
    assets: [
      A('qb', 'QB', 5000), A('rb', 'RB', 4000), A('wr', 'WR', 4500),
      A('b1', 'RB', 800), A('b2', 'WR', 200), A('b3', 'TE', 0),
    ],
  });
  it('does nothing while the roster still fits', () => {
    const r = applyRoster(mk(6), [], [A('new', 'WR', 900)], 7, lineupSlots)!;
    expect(r.drops).toEqual([]);
  });
  it('releases the cheapest bench players when a 1-for-2 overfills the roster', () => {
    const r = applyRoster(mk(6), [A('b1', 'RB', 800)], [A('x', 'WR', 3000), A('y', 'WR', 2900)], 6, lineupSlots)!;
    expect(r.drops.map((a) => a.id)).toEqual(['b3']);
    expect(r.after.some((a) => a.id === 'b3')).toBe(false);
  });
  it('never releases lineup players or the players just received, and rejects when nobody can go', () => {
    const only: TeamInput = { ...mk(3), assets: [A('qb', 'QB', 5000), A('rb', 'RB', 4000), A('wr', 'WR', 4500)] };
    expect(applyRoster(only, [], [A('x', 'WR', 100)], 3, lineupSlots)).toBeNull();
  });
  it('does not count picks or IR players against the limit', () => {
    const t = mk(6);
    t.assets.push(A('ir1', 'WR', 100, { rosterSlot: 'ir' }));
    const r = applyRoster(t, [A('ir1', 'WR', 100, { rosterSlot: 'ir' })], [PICK('pk', 3000)], 6, lineupSlots)!;
    expect(r.drops).toEqual([]);
  });
  it('is skipped when the limit is unknown', () => {
    expect(applyRoster(mk(6), [], [A('x', 'WR', 1)], null, lineupSlots)!.drops).toEqual([]);
  });
});

describe('suggestTrades with picks', () => {
  const SLOTS = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'BN', 'BN', 'BN'];
  function base(id: number, name: string, wr: number[], isMine = false, extra: Asset[] = []): TeamInput {
    const p = `t${id}`;
    return {
      rosterId: id, name, isMine, wins: null, losses: null, ties: null, activeCount: null,
      assets: [
        A(`${p}qb`, 'QB', 3000), A(`${p}rb0`, 'RB', 3000), A(`${p}rb1`, 'RB', 2500), A(`${p}rb2`, 'RB', 2000),
        ...wr.map((v, i) => A(`${p}wr${i}`, 'WR', v)), A(`${p}te`, 'TE', 2000), ...extra,
      ],
    };
  }
  function league(): LeagueInput {
    const me = base(1, 'Me', [6000, 5000, 4800], true);
    me.assets[4] = A('sellWR', 'WR', 6000, { tag: 'strong_sell', gap: -40, prod_pct: 45, value_pct: 85 });
    const rival = base(2, 'Rival', [2000, 1500, 1200], false, [PICK('theirFirst', 6500)]);
    return {
      dynasty: true, slots: SLOTS, strategyOverride: 'rebuilder', rosterCap: null,
      teams: [me, rival, base(3, 'C', [3000, 2500, 2000]), base(4, 'D', [3000, 2500, 2000]), base(5, 'E', [3000, 2500, 2000]), base(6, 'F', [3000, 2500, 2000])],
    };
  }

  it('can swap an overvalued player for a partner pick', () => {
    const { suggestions } = suggestTrades(league());
    const hit = suggestions.find((s) => s.give.some((a) => a.id === 'sellWR') && s.get.some((a) => a.position === 'PICK'));
    expect(hit).toBeTruthy();
    expect(hit!.forYou.join(' ')).toMatch(/draft capital|rebuild|rookie/i);
  });

  it('never proposes a trade that only moves picks', () => {
    const l = league();
    l.teams[0].assets.push(PICK('myFirst', 5500));
    for (const s of suggestTrades(l).suggestions) {
      expect([...s.give, ...s.get].some(isPlayer)).toBe(true);
    }
  });

  it('is unchanged for redraft leagues that have no picks', () => {
    const l = league();
    l.dynasty = false;
    for (const t of l.teams) t.assets = t.assets.filter(isPlayer);
    for (const s of suggestTrades(l).suggestions) expect([...s.give, ...s.get].every(isPlayer)).toBe(true);
  });
});
