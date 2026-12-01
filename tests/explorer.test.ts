import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { explain, filterRows, ordinal, parseQuery, tagCounts, type ExplorerRow } from '../src/lib/explorer/logic';

const row = (o: Partial<ExplorerRow>): ExplorerRow => ({
  sleeper_id: 'x', name: 'Player', position: 'WR', team: 'BUF', age: 25, injury: null,
  prod_pct: 70, value_pct: 40, value_gap: 30, overperf_z: 0, action_tag: 'strong_buy', quadrant: 'buy_low',
  fc_value: 3000, fc_trend_30d: 0, xfp_pg: 12, fp_pg: 12, games: 10, flags: [], ...o,
});

const rows: ExplorerRow[] = [
  row({ sleeper_id: 'a', name: 'Alpha Buy', value_gap: 30, fc_value: 2000 }),
  row({ sleeper_id: 'b', name: 'Bravo Buy', value_gap: 45, action_tag: 'strong_buy', fc_value: 1000 }),
  row({ sleeper_id: 'c', name: 'Charlie Sell', position: 'RB', value_gap: -30, action_tag: 'strong_sell', prod_pct: 30, value_pct: 80 }),
  row({ sleeper_id: 'd', name: 'Delta Sell', position: 'RB', value_gap: -15, action_tag: 'sell', fc_value: 5000 }),
  row({ sleeper_id: 'e', name: 'Echo Core', position: 'QB', action_tag: 'elite_core', value_gap: 3, prod_pct: 90 }),
  row({ sleeper_id: 'f', name: 'Foxtrot None', action_tag: null, value_pct: null, value_gap: null }),
  row({ sleeper_id: 'g', name: 'Golf Hold', action_tag: 'hold', value_gap: 5 }),
];

describe('parseQuery', () => {
  it('defaults and sanitises', () => {
    expect(parseQuery({})).toEqual({ view: 'buy', pos: null, q: '', mine: false });
    expect(parseQuery({ view: 'nope', pos: 'K', mine: '1' })).toEqual({ view: 'buy', pos: null, q: '', mine: true });
    expect(parseQuery({ view: 'sell', pos: 'RB', q: ' abc ' })).toEqual({ view: 'sell', pos: 'RB', q: 'abc', mine: false });
  });
});

describe('filterRows', () => {
  it('buy view: buy tags only, biggest gap first, untagged never listed', () => {
    const r = filterRows(rows, parseQuery({}), null);
    expect(r.map((x) => x.sleeper_id)).toEqual(['b', 'a']);
  });
  it('sell view: most negative gap first', () => {
    expect(filterRows(rows, parseQuery({ view: 'sell' }), null).map((x) => x.sleeper_id)).toEqual(['c', 'd']);
  });
  it('all view hides untagged and sorts by market value', () => {
    const r = filterRows(rows, parseQuery({ view: 'all' }), null);
    expect(r.find((x) => x.sleeper_id === 'f')).toBeUndefined();
    expect(r[0].sleeper_id).toBe('d');
  });
  it('position, search and mine filters combine', () => {
    expect(filterRows(rows, parseQuery({ view: 'sell', pos: 'RB' }), null)).toHaveLength(2);
    expect(filterRows(rows, parseQuery({ view: 'all', q: 'echo' }), null).map((x) => x.sleeper_id)).toEqual(['e']);
    expect(filterRows(rows, parseQuery({ view: 'all', mine: '1' }), new Set(['g'])).map((x) => x.sleeper_id)).toEqual(['g']);
    expect(filterRows(rows, parseQuery({ view: 'all', mine: '1' }), null)).toEqual([]);
  });
  it('counts tags', () => {
    expect(tagCounts(rows)).toMatchObject({ strong_buy: 2, strong_sell: 1, sell: 1, elite_core: 1, hold: 1 });
  });
});

describe('ordinal', () => {
  it('handles st/nd/rd/th and the teens', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 53, 70, 101, 111].map(ordinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '53rd', '70th', '101st', '111th']);
  });
});

describe('explain', () => {
  it('describes a regression-adjusted sell consistently with the stored gap', () => {
    // P 70, V 40, gap 10 => adjustment 20 => overperformance
    const lines = explain(row({ prod_pct: 70, value_pct: 40, value_gap: 10, action_tag: 'hold', xfp_pg: 10, fp_pg: 14 }), false);
    expect(lines.join(' ')).toMatch(/4\.0 more points per game/);
    expect(lines.join(' ')).toMatch(/reduced by 20/);
  });
  it('underperformance raises the gap', () => {
    const lines = explain(row({ prod_pct: 50, value_pct: 40, value_gap: 26, action_tag: 'strong_buy', xfp_pg: 14, fp_pg: 10 }), false);
    expect(lines.join(' ')).toMatch(/fewer points per game/);
    expect(lines.join(' ')).toMatch(/increased by 16/);
  });
  it('handles missing value, caveats and dynasty age', () => {
    expect(explain(row({ value_pct: null, value_gap: null, action_tag: null }), false)[0]).toMatch(/no market value/);
    const l = explain(row({ flags: ['low_sample', 'age_missing'], games: 2, injury: 'Q' }), true).join(' ');
    expect(l).toMatch(/Only 2 games/);
    expect(l).toMatch(/Age is unknown/);
    expect(l).toMatch(/Injury status: Q/);
    expect(explain(row({}), true).join(' ')).toMatch(/age adjustment/);
  });
  it('mentions big 30-day moves only', () => {
    expect(explain(row({ fc_trend_30d: -450 }), false).join(' ')).toMatch(/fallen by 450/);
    expect(explain(row({ fc_trend_30d: 20 }), false).join(' ')).not.toMatch(/30 days/);
  });
});

describe('scored_formats view', () => {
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

  it('summarises scores per format and season, and service_role can read it', async () => {
    await db.exec(`insert into players (sleeper_id, full_name) values ('s1','A'),('s2','B'),('s3','C')`);
    await db.exec(`insert into player_scores (format_id, season, sleeper_id, position, weights_version) values
      (1,2026,'s1','WR',1),(1,2026,'s2','WR',1),(2,2026,'s3','WR',1),(1,2025,'s3','WR',1)`);
    await db.exec('set role service_role');
    const r = await db.query<{ format_id: number; season: number; players: number }>(
      'select format_id, season, players from scored_formats order by format_id, season');
    await db.exec('reset role');
    expect(r.rows).toEqual([
      { format_id: 1, season: 2025, players: 1 },
      { format_id: 1, season: 2026, players: 2 },
      { format_id: 2, season: 2026, players: 1 },
    ]);
  });
  it('anonymous visitors cannot read it directly (the page reads server-side)', async () => {
    await db.exec('set role anon');
    await expect(db.query('select * from scored_formats')).rejects.toThrow();
    await db.exec('reset role');
  });
});
