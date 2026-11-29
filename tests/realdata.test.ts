import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCsv } from '@/lib/csv';
import { buildWeekRows } from '@/lib/ingest/weekRows';
import { rollupSeason } from '@/lib/ingest/rollup';
import { parseIdPairs } from '@/lib/ingest/idmap';

/**
 * Runs the transforms over the real 2026 downloads. Skipped unless TRADEEDGE_FIXTURES points at a
 * directory containing: stats.csv (stats_player_week_2026), ep.csv (ep_weekly_2026),
 * snaps.csv (snap_counts_2026) and ids.csv (db_playerids).
 */
const dir = process.env.TRADEEDGE_FIXTURES;
const have = dir && ['stats.csv', 'ep.csv', 'snaps.csv', 'ids.csv'].every((f) => existsSync(join(dir, f)));

describe.skipIf(!have)('real 2026 data', () => {
  const read = (f: string) => parseCsv(readFileSync(join(dir!, f), 'utf8'));

  it('merges and rolls up sensibly', () => {
    const pairs = parseIdPairs(read('ids.csv'));
    const pfrToGsis = new Map(pairs.filter((p) => p.pfr_id).map((p) => [p.pfr_id!, p.gsis_id]));
    const weekRows = buildWeekRows({ season: 2026, stats: read('stats.csv'), ep: read('ep.csv'), snaps: read('snaps.csv'), pfrToGsis });

    const n = weekRows.length;
    const cov = (f: (r: (typeof weekRows)[number]) => boolean) => weekRows.filter(f).length / n;
    console.log('week rows', n, 'xfp coverage', cov((r) => r.total_fantasy_points_exp != null).toFixed(3),
      'snap coverage', cov((r) => r.snap_pct != null).toFixed(3));
    expect(n).toBeGreaterThan(3000);
    // players who actually got touches should nearly all have an xFP row
    const usage = weekRows.filter((r) => r.carries + r.targets + r.attempts >= 3);
    expect(usage.filter((r) => r.total_fantasy_points_exp != null).length / usage.length).toBeGreaterThan(0.95);

    const season = rollupSeason(weekRows);
    const allen = pairs.find((p) => p.sleeper_id === '4984')!; // Josh Allen
    const a = season.find((s) => s.gsis_id === allen.gsis_id)!;
    console.log('Josh Allen', a);
    expect(a.position).toBe('QB');
    expect(a.games).toBeGreaterThan(5);
    expect(a.xfp_pg).toBeGreaterThan(12);
    expect(a.rush_xfp_share).toBeGreaterThan(0.05);

    // every season row must fit the column precisions of the schema
    for (const s of season) {
      for (const k of ['wopr', 'volume_share', 'rush_xfp_share', 'snap_pct'] as const) {
        const v = s[k]; if (v != null) expect(Math.abs(v)).toBeLessThan(100);
      }
      expect(Math.abs(s.xfp_pg ?? 0)).toBeLessThan(9999);
    }
  });
});
