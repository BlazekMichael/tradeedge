import { describe, expect, it } from 'vitest';
import { pairingsFrom, simulateOutlook, winProb } from '../src/lib/outlook';

describe('winProb', () => {
  it('is a coin flip for equals and favors the stronger team', () => {
    expect(winProb(100, 100)).toBeCloseTo(0.5, 5);
    expect(winProb(120, 100)).toBeGreaterThan(0.6);
    expect(winProb(120, 100) + winProb(100, 120)).toBeCloseTo(1, 5);
  });
});

describe('pairingsFrom', () => {
  it('pairs rosters sharing a matchup id and skips byes', () => {
    expect(pairingsFrom([{ roster_id: 1, matchup_id: 1 }, { roster_id: 2, matchup_id: 1 }, { roster_id: 3, matchup_id: null }, { roster_id: 4, matchup_id: 2 }])).toEqual([[1, 2]]);
  });
});

describe('simulateOutlook', () => {
  const teams = [1, 2, 3, 4].map((id) => ({ rosterId: id, wins: 0, losses: 0, ties: 0, strength: id === 1 ? 160 : 100 }));
  const week: Array<[number, number]> = [[1, 2], [3, 4]];
  const schedule = Array.from({ length: 6 }, () => week);
  it('gives the strongest team the best odds and is deterministic', () => {
    const a = simulateOutlook(teams, schedule, 2);
    const b = simulateOutlook(teams, schedule, 2);
    expect(a).toEqual(b);
    const t1 = a.find((x) => x.rosterId === 1)!;
    expect(t1.playoffPct).toBeGreaterThan(a.find((x) => x.rosterId === 3)!.playoffPct);
    expect(t1.expectedWins).toBeGreaterThan(3);
    expect(a.reduce((s, x) => s + x.playoffPct, 0)).toBeCloseTo(200, 0);
  });
  it('ranks schedule difficulty by opponent strength', () => {
    const a = simulateOutlook(teams, schedule, 2, 50);
    expect(a.find((x) => x.rosterId === 2)!.scheduleRank).toBe(1);
  });
  it('locks in a team that already clinched with nothing left to play', () => {
    const done = [{ rosterId: 1, wins: 9, losses: 0, ties: 0, strength: 100 }, { rosterId: 2, wins: 0, losses: 9, ties: 0, strength: 100 }];
    const r = simulateOutlook(done, [], 1);
    expect(r.find((x) => x.rosterId === 1)!.playoffPct).toBe(100);
    expect(r.find((x) => x.rosterId === 2)!.playoffPct).toBe(0);
  });
});
