import { describe, expect, it } from 'vitest';
import { buildContext, recencyMean } from '../src/lib/context/trend';
import { defenseRatings } from '../src/lib/context/defense';
import { nflTeam, parseGames, upcomingGames } from '../src/lib/context/schedule';
import type { PlayerWeekRow } from '../src/lib/types';

const W = (gsis: string, week: number, xfp: number, snap: number, o: Partial<PlayerWeekRow> = {}): PlayerWeekRow => ({
  season: 2026, week, gsis_id: gsis, team: 'LA', opponent_team: 'SF', position: 'RB', targets: 2, carries: 10, receptions: 1, attempts: 0, dropbacks: 0,
  target_share: null, air_yards_share: null, wopr: null, rush_share: null, snap_pct: snap, offense_snaps: 30,
  passing_epa: null, rushing_epa: null, receiving_epa: null, fantasy_points_ppr: xfp, total_fantasy_points_exp: xfp,
  pass_fantasy_points_exp: null, rush_fantasy_points_exp: null, rec_fantasy_points_exp: null, receptions_exp: null, ...o,
});

describe('recencyMean', () => {
  it('weights the newest game most and skips gaps', () => {
    expect(recencyMean([10, 10, 20])).toBeGreaterThan(13);
    expect(recencyMean([null, 8])).toBe(8);
    expect(recencyMean([])).toBeNull();
  });
});

describe('buildContext', () => {
  const rising = [0.23, 0.45, 0.29, 0.15, 0.27, 0.28, 0.44, 0.31, 0.36, 0.51, 0.74, 0.83].map((s, i) => W('corum', i + 1, 3 + s * 12, s));
  const kx = [15, 15, 18, 22, 17, 14, 15, 14, 12, 10, 11, 8];
  const falling = [0.64, 0.55, 0.71, 0.83, 0.73, 0.72, 0.51, 0.69, 0.64, 0.51, 0.49, 0.57].map((s, i) => W('kyren', i + 1, kx[i], s));
  const flat = Array.from({ length: 10 }, (_, i) => W('flat', i + 1, 10, 0.6));
  const out = Object.fromEntries(buildContext([...rising, ...falling, ...flat]).map((r) => [r.gsis_id, r]));

  it('reads a player whose snaps surged as rising and one who lost snaps as falling', () => {
    expect(out.corum.trend_label).toBe('rising');
    expect(out.corum.role_trend!).toBeGreaterThan(0.25);
    expect(out.kyren.trend_label).toBe('falling');
    expect(out.kyren.role_trend!).toBeLessThan(-0.1);
    expect(out.flat.trend_label).toBe('steady');
    expect(out.flat.role_trend).toBe(0);
  });
  it('shrinks the trend when there is little evidence', () => {
    const few = buildContext([W('x', 1, 2, 0.2), W('x', 2, 14, 0.8)]).find((r) => r.gsis_id === 'x')!;
    const many = buildContext([...Array.from({ length: 8 }, (_, i) => W('y', i + 1, 2, 0.2)), W('y', 9, 14, 0.8), W('y', 10, 14, 0.8)]).find((r) => r.gsis_id === 'y')!;
    expect(Math.abs(few.role_trend!)).toBeLessThan(Math.abs(many.role_trend!) + 0.3);
    expect(few.games).toBe(2);
    expect(many.last_week).toBe(10);
  });
  it('records the last week played and falls back to actual points when xFP is missing', () => {
    const r = buildContext([W('z', 3, 10, 0.5, { total_fantasy_points_exp: null, fantasy_points_ppr: 9 })])[0];
    expect(r.last_week).toBe(3);
    expect(r.xfp_season).toBe(9);
  });
});

describe('defenseRatings', () => {
  it('rates defenses against the league average and shrinks small samples', () => {
    const rows = [
      ...[1, 2, 3, 4, 5, 6].map((w) => W(`a${w}`, w, 30, 0.8, { opponent_team: 'SOFT', fantasy_points_ppr: 30 })),
      ...[1, 2, 3, 4, 5, 6].map((w) => W(`b${w}`, w, 10, 0.8, { opponent_team: 'TOUGH', fantasy_points_ppr: 10 })),
      ...[1, 2, 3, 4, 5, 6].map((w) => W(`c${w}`, w, 20, 0.8, { opponent_team: 'MID', fantasy_points_ppr: 20 })),
    ];
    const r = Object.fromEntries(defenseRatings(rows).map((d) => [d.team, d]));
    expect(r.SOFT.ratio).toBeGreaterThan(1.1);
    expect(r.TOUGH.ratio).toBeLessThan(0.9);
    expect(r.MID.ratio).toBeCloseTo(1, 2);
    const early = defenseRatings([W('q', 1, 30, 0.8, { opponent_team: 'SOFT', fantasy_points_ppr: 30 }), W('r', 1, 10, 0.8, { opponent_team: 'TOUGH', fantasy_points_ppr: 10 })]);
    expect(early.find((d) => d.team === 'SOFT')!.ratio).toBeLessThan(r.SOFT.ratio);
  });
});

describe('schedule', () => {
  const rows = [
    { season: '2026', game_type: 'REG', week: '13', home_team: 'LA', away_team: 'KC', gameday: '2026-12-01' },
    { season: '2026', game_type: 'REG', week: '14', home_team: 'LA', away_team: 'ARI', gameday: '2026-12-08' },
    { season: '2026', game_type: 'REG', week: '15', home_team: 'SEA', away_team: 'LA', gameday: '2026-12-15' },
    { season: '2026', game_type: 'POST', week: '19', home_team: 'LA', away_team: 'SEA', gameday: '2027-01-15' },
    { season: '2025', game_type: 'REG', week: '1', home_team: 'LA', away_team: 'SEA', gameday: '2025-09-07' },
  ];
  it('keeps regular-season games for the season and maps Sleeper codes', () => {
    expect(parseGames(rows as any, 2026)).toHaveLength(3);
    expect(nflTeam('LAR')).toBe('LA');
    expect(nflTeam('kc')).toBe('KC');
    expect(nflTeam(null)).toBeNull();
  });
  it('lists the next games from a date', () => {
    const g = parseGames(rows as any, 2026);
    expect(upcomingGames(g, 'LAR', '2026-12-02', 5)).toEqual([
      { week: 14, opp: 'ARI', home: true, gameday: '2026-12-08' },
      { week: 15, opp: 'SEA', home: false, gameday: '2026-12-15' },
    ]);
    expect(upcomingGames(g, 'LAR', '2026-12-02', 1)).toHaveLength(1);
    expect(upcomingGames(g, 'XXX', '2026-12-02', 3)).toEqual([]);
  });
});

import { adjustContext, injuryFactor, weekAvailability, type ContextInput } from '../src/lib/context/adjust';

const base = (o: Partial<ContextInput> = {}): ContextInput => ({ position: 'RB', injury: null, dynasty: false, trend: null, upcoming: [], ...o });
const tr = (roleTrend: number, o: any = {}) => ({ label: roleTrend >= 0.15 ? 'rising' : roleTrend <= -0.15 ? 'falling' : 'steady', roleTrend, xfpRecent: 17, xfpSeason: 11, snapRecent: 0.68, snapSeason: 0.4, lastWeek: 13, asOfWeek: 13, ...o });

describe('adjustContext', () => {
  it('is neutral with no information', () => {
    const c = adjustContext(base());
    expect(c.mult).toBe(1);
    expect(c.weekMult).toBe(1);
    expect(c.notes).toEqual([]);
  });
  it('raises value for a growing role and lowers it for a shrinking one, less so in dynasty', () => {
    const up = adjustContext(base({ trend: tr(0.46) }));
    const down = adjustContext(base({ trend: tr(-0.2) }));
    expect(up.mult).toBeGreaterThan(1.15);
    expect(down.mult).toBeLessThan(0.95);
    expect(up.notes[0]).toMatch(/Role growing/);
    expect(down.notes[0]).toMatch(/Role shrinking/);
    expect(adjustContext(base({ trend: tr(0.46), dynasty: true })).mult).toBeLessThan(up.mult);
  });
  it('makes a tough schedule less desirable and a soft one more', () => {
    const tough = adjustContext(base({ upcoming: [0.8, 0.85, 0.82, 0.9].map((ratio, i) => ({ opp: `T${i}`, ratio })) }));
    const soft = adjustContext(base({ upcoming: [1.2, 1.15, 1.25, 1.1].map((ratio, i) => ({ opp: `S${i}`, ratio })) }));
    expect(tough.mult).toBeLessThan(0.95);
    expect(soft.mult).toBeGreaterThan(1.05);
    expect(tough.notes[0]).toMatch(/Tough schedule/);
    expect(soft.notes[0]).toMatch(/Soft schedule/);
    expect(tough.weekMult).toBeLessThan(1);
  });
  it('cuts value for injuries, hard in a season race and lightly in dynasty', () => {
    expect(adjustContext(base({ injury: 'Out' })).mult).toBe(0.55);
    expect(adjustContext(base({ injury: 'Out', dynasty: true })).mult).toBe(0.92);
    expect(adjustContext(base({ injury: 'Out' })).weekMult).toBe(0);
    expect(adjustContext(base({ injury: 'Questionable' })).mult).toBe(0.95);
    expect(injuryFactor('IR', false).severity).toBe('out');
    expect(weekAvailability('Doubtful')).toBe(0.25);
  });
  it('flags a long absence when no injury is listed', () => {
    const c = adjustContext(base({ trend: tr(0, { lastWeek: 9, asOfWeek: 13 }) }));
    expect(c.mult).toBe(0.9);
    expect(c.notes.join(' ')).toMatch(/since week 9/);
  });
  it('keeps the multiplier within limits', () => {
    const c = adjustContext(base({ injury: 'Out', trend: tr(-0.6), upcoming: [{ opp: 'X', ratio: 0.7 }] }));
    expect(c.mult).toBeGreaterThanOrEqual(0.5);
    expect(adjustContext(base({ trend: tr(0.6), upcoming: [{ opp: 'X', ratio: 1.4 }] })).mult).toBeLessThanOrEqual(1.3);
  });
});
