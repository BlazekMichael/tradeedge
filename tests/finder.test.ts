import { describe, expect, it } from 'vitest';
import { findTradesForTarget } from '../src/lib/trades/target';
import { checkSaved, type SavedRow } from '../src/lib/trades/saved';
import { rankWaivers } from '../src/lib/trades/waivers';
import type { Asset, LeagueInput, TeamInput } from '../src/lib/trades/types';
import type { Position } from '../src/lib/types';

const A = (id: string, position: Position, value: number, o: Partial<Asset> = {}): Asset => ({
  id, name: id, position, team: 'XXX', age: 26, injury: null, value, tag: 'hold', gap: 0,
  prod_pct: 50, value_pct: 50, games: 10, flags: [], rosterSlot: 'active', ...o,
});

const SLOTS = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'BN', 'BN', 'BN'];

function team(id: number, name: string, wr: number[], isMine = false, extra: Asset[] = [], activeCount: number | null = null): TeamInput {
  const p = `t${id}`;
  return {
    rosterId: id, name, isMine, wins: null, losses: null, ties: null, activeCount,
    assets: [
      A(`${p}qb`, 'QB', 3000), A(`${p}rb0`, 'RB', 3000), A(`${p}rb1`, 'RB', 2500), A(`${p}rb2`, 'RB', 2000),
      ...wr.map((v, i) => A(`${p}wr${i}`, 'WR', v)), A(`${p}te`, 'TE', 2000), ...extra,
    ],
  };
}

function league(over: Partial<LeagueInput> = {}): LeagueInput {
  const me = team(1, 'Me', [4800, 4500, 4000], true);
  // The target: Rival's best receiver, worth about what my two WRs are worth together.
  const rival = team(2, 'Rival', [5000, 1500, 1200], false, [], null);
  rival.assets[4] = A('target', 'WR', 5000, { tag: 'buy', gap: 20, prod_pct: 80, value_pct: 60 });
  return {
    dynasty: false, slots: SLOTS, strategyOverride: null, rosterCap: null,
    teams: [me, rival, team(3, 'C', [3000, 2500, 2000]), team(4, 'D', [3000, 2500, 2000]), team(5, 'E', [3000, 2500, 2000]), team(6, 'F', [3000, 2500, 2000])],
    ...over,
  };
}

describe('findTradesForTarget', () => {
  it('builds fair offers for the chosen player, all aimed at his owner', () => {
    const r = findTradesForTarget(league(), 'target');
    expect(r.target?.id).toBe('target');
    expect(r.ownerName).toBe('Rival');
    expect(r.suggestions.length).toBeGreaterThan(0);
    for (const s of r.suggestions) {
      expect(s.kind).toBe('target');
      expect(s.partnerRosterId).toBe(2);
      expect(s.get.some((a) => a.id === 'target')).toBe(true);
      expect(Math.abs(s.deltaPct)).toBeLessThanOrEqual(10.01);
      expect(s.give.every((a) => a.id.startsWith('t1'))).toBe(true);
    }
  });

  it('is deterministic', () => {
    const a = findTradesForTarget(league(), 'target').suggestions.map((s) => s.give.map((x) => x.id).join() + '>' + s.get.map((x) => x.id).join());
    const b = findTradesForTarget(league(), 'target').suggestions.map((s) => s.give.map((x) => x.id).join() + '>' + s.get.map((x) => x.id).join());
    expect(a).toEqual(b);
  });

  it('reports a player who is on my own team or who does not exist', () => {
    expect(findTradesForTarget(league(), 't1wr0').problem).toBe('on_my_team');
    expect(findTradesForTarget(league(), 'nobody').problem).toBe('not_found');
  });

  it('returns nothing when nothing I own is close to his value', () => {
    const l = league();
    l.teams[1].assets.find((a) => a.id === 'target')!.value = 30000;
    expect(findTradesForTarget(l, 'target').suggestions).toEqual([]);
  });

  it('respects roster limits: a full roster with nobody to cut cannot take a 2-for-1', () => {
    const l = league({ rosterCap: 8 });
    // Every player is in the best lineup or part of the deal, so there is no one to release.
    l.teams[0].activeCount = 8;
    l.teams[0].assets = l.teams[0].assets.slice(0, 8);
    for (const s of findTradesForTarget(l, 'target').suggestions) {
      const net = s.get.filter((a) => a.position !== 'PICK').length - s.give.filter((a) => a.position !== 'PICK').length;
      if (net > 0) expect(s.myDrops.length).toBeGreaterThanOrEqual(net);
    }
  });
});

describe('rankWaivers', () => {
  const fa = (id: string, pos: Position, value: number, o: Partial<Asset> = {}) => A(id, pos, value, { rosterSlot: undefined, ...o });

  it('puts a free agent who would start above one who would not, and skips rostered or worthless players', () => {
    const l = league();
    const picks = rankWaivers(l, [
      fa('startWR', 'WR', 4600),
      fa('benchTE', 'TE', 300),
      fa('t1qb', 'QB', 9000), // already on my roster: ignored
      fa('zero', 'WR', 0),
    ]);
    expect(picks[0].player.id).toBe('startWR');
    expect(picks[0].kind).toBe('starter');
    expect(picks.some((p) => p.player.id === 't1qb' || p.player.id === 'zero')).toBe(false);
  });

  it('flags production the market is slow on as a stash and credits strong buys', () => {
    const l = league();
    const picks = rankWaivers(l, [fa('sleeper', 'WR', 200, { tag: 'strong_buy', gap: 35, prod_pct: 85, value_pct: 20 }), fa('plain', 'WR', 200)]);
    const s = picks.find((p) => p.player.id === 'sleeper')!;
    expect(s.kind).toBe('stash');
    expect(s.reasons.join(' ')).toMatch(/85th percentile/);
    expect(picks.findIndex((p) => p.player.id === 'sleeper')).toBeLessThan(picks.findIndex((p) => p.player.id === 'plain') === -1 ? 99 : picks.findIndex((p) => p.player.id === 'plain'));
  });

  it('names the cheapest releasable player when the roster is full, and never a starter', () => {
    const l = league({ rosterCap: 10 });
    const me = l.teams[0];
    me.assets.push(A('junk', 'WR', 10), A('spare', 'RB', 400));
    me.activeCount = 10;
    const picks = rankWaivers(l, [fa('upgrade', 'WR', 4700)]);
    expect(picks[0].drop?.id).toBe('junk');
    expect(picks[0].reasons.join(' ')).toMatch(/roster is full/);
  });

  it('skips a pickup when nobody can be released', () => {
    const l = league({ rosterCap: 7 });
    // Seven players fill all seven starting slots, and a free agent who would not start cannot displace anyone.
    l.teams[0].assets = l.teams[0].assets.filter((a) => a.id !== 't1rb2');
    l.teams[0].activeCount = l.teams[0].assets.length;
    expect(l.teams[0].assets.length).toBe(7);
    expect(rankWaivers(l, [fa('x', 'WR', 300, { tag: 'strong_buy', gap: 30 })])).toEqual([]);
  });

  it('sends a displaced starter to the bench and releases him only when the roster is full', () => {
    const l = league({ rosterCap: 7 });
    l.teams[0].assets = l.teams[0].assets.filter((a) => a.id !== 't1rb2');
    l.teams[0].activeCount = 7;
    const [p] = rankWaivers(l, [fa('x', 'WR', 4700)]);
    expect(p.kind).toBe('starter');
    expect(p.drop).not.toBeNull();
  });
});

describe('checkSaved', () => {
  const mine = new Map([['g1', A('g1', 'WR', 4000)], ['g2', A('g2', 'RB', 1000)]]);
  const theirs = new Map([['r1', A('r1', 'WR', 4900)]]);
  const row = (o: Partial<SavedRow> = {}): SavedRow => ({
    give_ids: ['g1'], get_ids: ['r1'], value_delta_pct: 18.4, status: 'idea',
    snapshot: { values: { g1: 4000, r1: 4900 } }, ...o,
  });
  const nm = (id: string) => `N-${id}`;

  it('is valid when nothing moved', () => {
    const r = checkSaved(row(), mine, theirs, nm);
    expect(r.state).toBe('valid');
    expect(r.nowDeltaPct).toBeCloseTo(18.4, 1);
  });
  it('is invalid when an asset left the roster it needed to be on', () => {
    const r = checkSaved(row({ give_ids: ['gone'] }), mine, theirs, nm);
    expect(r.state).toBe('invalid');
    expect(r.reasons[0]).toMatch(/N-gone is no longer on your roster/);
    expect(checkSaved(row({ get_ids: ['gone'] }), mine, theirs, nm).reasons[0]).toMatch(/no longer on their roster/);
    expect(checkSaved(row(), mine, null, nm).state).toBe('invalid');
  });
  it('is changed when a value moved a lot since saving', () => {
    const t2 = new Map([['r1', A('r1', 'WR', 3000)]]);
    const r = checkSaved(row(), mine, t2, nm);
    expect(r.state).toBe('changed');
    expect(r.reasons.join(' ')).toMatch(/fell from 4900 to 3000/);
  });
  it('does not re-check finished deals', () => {
    expect(checkSaved(row({ status: 'accepted', give_ids: ['gone'] }), mine, theirs, nm).state).toBe('valid');
    expect(checkSaved(row({ status: 'declined' }), mine, null, nm).state).toBe('valid');
  });
  it('works for deals saved before snapshots existed', () => {
    expect(checkSaved(row({ snapshot: null }), mine, theirs, nm).state).toBe('valid');
  });
});
