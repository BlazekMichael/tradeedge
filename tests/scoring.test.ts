import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scoreFormat, type FcValue, type PlayerInfo } from '../src/lib/scoring/engine';
import { blend, clamp, percentileRank, shrink, stdev } from '../src/lib/scoring/math';
import { agePoints, dynastyAdjust, quadrantFor, tagFor } from '../src/lib/scoring/valueGap';
import { DEFAULT_WEIGHTS_V1, weightsFromRows } from '../src/lib/scoring/weights';
import type { LeagueFormat, PlayerSeasonRow } from '../src/lib/types';

describe('math', () => {
  it('percentileRank: ties count half, edges are 0 and 100', () => {
    const pool = [1, 2, 3, 4];
    expect(percentileRank(pool, 0)).toBe(0);
    expect(percentileRank(pool, 5)).toBe(100);
    expect(percentileRank(pool, 2.5)).toBe(50);
    expect(percentileRank([2, 2, 2, 2], 2)).toBe(50);
    expect(percentileRank([], 3)).toBe(50);
  });
  it('shrink gives half credit at 4 games', () => {
    expect(shrink(2, 4)).toBe(1);
    expect(shrink(2, 12)).toBeCloseTo(1.5);
  });
  it('blend falls back to whichever side exists', () => {
    expect(blend(10, 20)).toBeCloseTo(14);
    expect(blend(null, 20)).toBe(20);
    expect(blend(10, null)).toBe(10);
    expect(blend(null, null)).toBeNull();
  });
  it('clamp / stdev basics', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(stdev([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2);
  });
});

describe('tags and age', () => {
  it('follows the Phase 1 thresholds in order', () => {
    expect(tagFor(30, 60, 30)).toBe('strong_buy');
    expect(tagFor(30, 45, 15)).toBe('hold'); // gap >= 25 but P < 50: too weak for strong, too big for the buy band
  });
  it('buy tags need some market value', () => {
    expect(tagFor(60, 70, 0)).toBe('hold');
    expect(tagFor(15, 60, 2)).toBe('hold');
    expect(tagFor(60, 70, 5)).toBe('strong_buy');
  });
  it('buy band is 12..25 with P >= 40', () => {
    expect(tagFor(15, 45, 30)).toBe('buy');
    expect(tagFor(15, 39, 45)).toBe('hold');
    expect(tagFor(15, 39, 24)).toBe('fade');
  });
  it('sell side mirrors it with V floors', () => {
    expect(tagFor(-30, 40, 70)).toBe('strong_sell');
    expect(tagFor(-15, 40, 55)).toBe('sell');
    expect(tagFor(-15, 20, 30)).toBe('fade');
    expect(tagFor(-30, 20, 40)).toBe('hold'); // V < 50 so not a strong sell, and gap too big for the sell band
    expect(tagFor(-30, 20, 30)).toBe('fade'); // cheap-because-bad is not a sell
  });
  it('elite core and fade', () => {
    expect(tagFor(5, 80, 80)).toBe('elite_core');
    expect(tagFor(0, 30, 30)).toBe('fade');
    expect(tagFor(0, 50, 50)).toBe('hold');
  });
  it('quadrants split at 50', () => {
    expect(quadrantFor(60, 40)).toBe('buy_low');
    expect(quadrantFor(40, 60)).toBe('sell_high');
    expect(quadrantFor(60, 60)).toBe('elite_core');
    expect(quadrantFor(40, 40)).toBe('fade');
  });
  it('age curves', () => {
    expect(agePoints('RB', 22)).toBe(4);
    expect(agePoints('RB', 29)).toBe(-15);
    expect(agePoints('WR', 27)).toBe(0);
    expect(agePoints('WR', 31)).toBe(-12);
    expect(agePoints('QB', 36)).toBe(-9);
    expect(agePoints('TE', 24)).toBe(3);
    expect(agePoints('TE', null)).toBe(0);
    expect(dynastyAdjust(50, 'RB', 29)).toBeCloseTo(0.7 * 50 + 0.3 * 35);
    expect(dynastyAdjust(98, 'RB', 22)).toBeCloseTo(0.7 * 98 + 0.3 * 100);
  });
});

describe('weights', () => {
  it('defaults sum to 1 and include xfp_pg', () => {
    for (const w of Object.values(DEFAULT_WEIGHTS_V1)) {
      expect(Object.values(w).reduce((a, b) => a + (b ?? 0), 0)).toBeCloseTo(1);
      expect(w.xfp_pg).toBeDefined();
    }
  });
  it('rejects bad rows', () => {
    const mk = (pos: string, metric: string, weight: number) => ({ version: 1, position: pos, metric, weight });
    expect(() => weightsFromRows([])).toThrow();
    expect(() => weightsFromRows([mk('QB', 'bogus', 1)])).toThrow(/Unknown/);
    expect(() => weightsFromRows([mk('QB', 'xfp_pg', 0.5)])).toThrow();
  });
});

// ---- engine -------------------------------------------------------------

const FORMAT: LeagueFormat = { is_dynasty: false, num_qbs: 1, num_teams: 12, ppr: 1, tep: 'none' };

function wr(i: number, over: Partial<PlayerSeasonRow> = {}): PlayerSeasonRow {
  const x = 6 + i * 0.5;
  return {
    season: 2026, gsis_id: `g${i}`, position: 'WR', games: 10, recent_games: 6, as_of_week: 10,
    xfp_pg: x, xfp_pg_recent: x, fp_pg: x, fp_pg_recent: x,
    rec_exp_pg: 4, rec_exp_pg_recent: 4, rec_pg: 4, rec_pg_recent: 4,
    epa_per_play: 0.05 + i * 0.01, epa_per_play_recent: 0.05 + i * 0.01,
    volume_share: null, volume_share_recent: null,
    wopr: 0.3 + i * 0.01, wopr_recent: 0.3 + i * 0.01,
    rush_xfp_share: null, rush_xfp_share_recent: null,
    snap_pct: 0.8, snap_pct_recent: 0.8,
    ...over,
  };
}

function world(n = 20, tweak: (i: number) => Partial<PlayerSeasonRow> = () => ({})) {
  const seasonRows: PlayerSeasonRow[] = [];
  const players: PlayerInfo[] = [];
  const fcValues: FcValue[] = [];
  for (let i = 0; i < n; i++) {
    seasonRows.push(wr(i, tweak(i)));
    players.push({ sleeper_id: `s${i}`, gsis_id: `g${i}`, position: 'WR', age: 25 });
    fcValues.push({ sleeper_id: `s${i}`, position: 'WR', value: 1000 + i * 400, trend_30_day: 0, maybe_age: 25 });
  }
  return { seasonRows, players, fcValues };
}

const run = (w: ReturnType<typeof world>, format = FORMAT) =>
  scoreFormat({ formatId: 1, format, season: 2026, weightsVersion: 1, weights: DEFAULT_WEIGHTS_V1, ...w });

describe('scoreFormat', () => {
  it('perfectly value-aligned players land near gap 0 and rank monotonically', () => {
    const rows = run(world());
    expect(rows).toHaveLength(20);
    const by = new Map(rows.map((r) => [r.sleeper_id, r]));
    expect(by.get('s19')!.prod_pct).toBeGreaterThan(by.get('s0')!.prod_pct);
    for (const r of rows) expect(Math.abs(r.value_gap!)).toBeLessThan(15);
  });

  it('good production with a cheap price becomes a buy', () => {
    const w = world();
    w.fcValues[18].value = 1800; // s18 is the 2nd best producer, priced near the bottom (but still in the market)
    const r = run(w).find((x) => x.sleeper_id === 's18')!;
    expect(r.value_gap!).toBeGreaterThan(25);
    expect(r.action_tag).toBe('strong_buy');
    expect(r.quadrant).toBe('buy_low');
  });

  it('expensive but poor producer becomes a sell', () => {
    const w = world();
    w.fcValues[2].value = 1000 + 19 * 400 + 500; // s2 is a bottom producer priced at the top
    const r = run(w).find((x) => x.sleeper_id === 's2')!;
    expect(r.value_gap!).toBeLessThan(-25);
    expect(['strong_sell']).toContain(r.action_tag);
  });

  it('overperformance vs xFP pushes the gap down (regression risk)', () => {
    const base = run(world()).find((x) => x.sleeper_id === 's10')!;
    const hot = run(world(20, (i) => (i === 10 ? { fp_pg: 16, fp_pg_recent: 16 } : {}))).find((x) => x.sleeper_id === 's10')!;
    expect(hot.overperf_z!).toBeGreaterThan(1);
    expect(hot.value_gap!).toBeLessThan(base.value_gap!);
  });

  it('tiny samples are scored but never tagged buy/sell', () => {
    const w = world(20, (i) => (i === 18 ? { games: 2 } : {}));
    w.fcValues[18].value = 1000;
    const r = run(w).find((x) => x.sleeper_id === 's18');
    expect(r?.flags).toContain('low_sample');
    expect(r?.action_tag).toBe('hold');
  });

  it('players without a FantasyCalc row get no tag and a flag', () => {
    const w = world();
    w.fcValues = w.fcValues.filter((v) => v.sleeper_id !== 's5');
    const r = run(w).find((x) => x.sleeper_id === 's5')!;
    expect(r.action_tag).toBeNull();
    expect(r.value_gap).toBeNull();
    expect(r.flags).toContain('no_value');
  });

  it('dynasty: age lowers an older player and flags missing age', () => {
    const dyn: LeagueFormat = { ...FORMAT, is_dynasty: true };
    const w = world();
    w.players[10].age = 31;
    w.players[11].age = null;
    w.fcValues[11].maybe_age = null;
    const redraft = run(w).find((x) => x.sleeper_id === 's10')!;
    const rows = run(w, dyn);
    expect(rows.find((x) => x.sleeper_id === 's10')!.prod_pct).toBeLessThan(redraft.prod_pct);
    expect(rows.find((x) => x.sleeper_id === 's11')!.flags).toContain('age_missing');
  });

  it('fringe players with no market value are not strong buys just because they beat other fringe players', () => {
    // 150 WRs of rising production; only the top 90 (the value pool) have meaningful value.
    const w = world(150);
    w.fcValues = w.fcValues.map((v, i) => ({ ...v, value: i >= 60 ? 1000 + (i - 60) * 100 : 0 }));
    const rows = run(w);
    const fringe = rows.filter((r) => Number(r.sleeper_id.slice(1)) < 60 && Number(r.sleeper_id.slice(1)) >= 30);
    expect(fringe.length).toBeGreaterThan(0);
    for (const r of fringe) expect(r.action_tag).not.toBe('strong_buy');
  });

  it('too small a pool emits nothing instead of noise', () => {
    expect(run(world(4))).toHaveLength(0);
  });

  it('is deterministic and ignores players with no id mapping', () => {
    const w = world();
    w.players[3].gsis_id = null;
    const a = run(w);
    const b = run(w);
    expect(a).toEqual(b);
    expect(a.find((x) => x.sleeper_id === 's3')).toBeUndefined();
  });
});

// ---- DB -----------------------------------------------------------------

describe('database', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create schema auth;
      create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create role anon; create role authenticated; create role service_role bypassrls;`);
    const dir = join(process.cwd(), 'supabase/migrations');
    for (const f of readdirSync(dir).sort()) {
      await db.exec(readFileSync(join(dir, f), 'utf8').replace(/create extension if not exists pgcrypto;/i, ''));
    }
  });
  afterAll(async () => db.close());

  it('seeded weights equal the in-code defaults and validate', async () => {
    const r = await db.query<any>('select version, position, metric, weight from scoring_weights');
    const { weights, version } = weightsFromRows(r.rows);
    expect(version).toBe(1);
    expect(weights).toEqual(DEFAULT_WEIGHTS_V1);
  });

  it('0004 columns accept engine output', async () => {
    await db.exec(`insert into players (sleeper_id, full_name) select 's'||g, 'P'||g from generate_series(0,19) g`);
    const w = world();
    w.fcValues[18].value = 1000;
    const rows = run(w);
    for (const r of rows) {
      await db.query(
        `insert into player_scores (format_id, season, sleeper_id, position, weights_version, prod_score_z, prod_pct,
           value_pct, overperf_z, value_gap, action_tag, quadrant, fc_value, fc_trend_30d, xfp_pg, fp_pg, epa_per_play, games, flags)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [r.format_id, r.season, r.sleeper_id, r.position, r.weights_version, r.prod_score_z, r.prod_pct, r.value_pct,
         r.overperf_z, r.value_gap, r.action_tag, r.quadrant, r.fc_value, r.fc_trend_30d, r.xfp_pg, r.fp_pg,
         r.epa_per_play, r.games, r.flags],
      );
    }
    const n = await db.query<{ n: number }>('select count(*)::int n from player_scores');
    expect(n.rows[0].n).toBe(rows.length);
  });
});
