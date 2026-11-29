import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCsv } from '@/lib/csv';
import { buildWeekRows } from '@/lib/ingest/weekRows';
import { rollupSeason } from '@/lib/ingest/rollup';
import { parseIdPairs } from '@/lib/ingest/idmap';
import { scoreFormat } from '@/lib/scoring/engine';
import { DEFAULT_WEIGHTS_V1 } from '@/lib/scoring/weights';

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

  it('scores the real season end to end with a synthetic market', () => {
    const pairs = parseIdPairs(read('ids.csv'));
    const pfrToGsis = new Map(pairs.filter((p) => p.pfr_id).map((p) => [p.pfr_id!, p.gsis_id]));
    const weekRows = buildWeekRows({ season: 2026, stats: read('stats.csv'), ep: read('ep.csv'), snaps: read('snaps.csv'), pfrToGsis });
    const seasonRows = rollupSeason(weekRows);
    const names = new Map(read('ids.csv').map((r) => [r.sleeper_id, r.name]));
    const players = pairs.map((p) => ({ sleeper_id: p.sleeper_id, gsis_id: p.gsis_id, position: null as string | null, age: null as number | null }));
    const posByGsis = new Map(seasonRows.map((s) => [s.gsis_id, s.position]));
    for (const p of players) p.position = posByGsis.get(p.gsis_id) ?? null;
    // Market stand-in: value follows season xFP rank per position, i.e. a "perfectly efficient" market.
    const fcValues = seasonRows
      .map((s) => ({ s, p: players.find((x) => x.gsis_id === s.gsis_id) }))
      .filter((x) => x.p && x.s.games >= 3)
      .map((x) => ({ sleeper_id: x.p!.sleeper_id, position: x.s.position, value: Math.round((x.s.xfp_pg ?? 0) * 500), trend_30_day: 0, maybe_age: null }));
    const rows = scoreFormat({
      formatId: 1, season: 2026, weightsVersion: 1, weights: DEFAULT_WEIGHTS_V1,
      format: { is_dynasty: false, num_qbs: 1, num_teams: 12, ppr: 1, tep: 'none' },
      seasonRows, players, fcValues,
    });
    const tally: Record<string, number> = {};
    for (const r of rows) tally[r.action_tag ?? 'none'] = (tally[r.action_tag ?? 'none'] ?? 0) + 1;
    console.log('scored', rows.length, 'tags', tally);
    for (const pos of ['QB', 'RB', 'WR', 'TE']) {
      const top = rows.filter((r) => r.position === pos).sort((a, b) => b.prod_pct - a.prod_pct).slice(0, 5)
        .map((r) => `${names.get(r.sleeper_id)} P${r.prod_pct} OP${r.overperf_z}`);
      console.log(pos, 'top production:', top.join(' | '));
    }
    expect(rows.length).toBeGreaterThan(100);
    for (const r of rows) {
      expect(r.prod_pct).toBeGreaterThanOrEqual(0);
      expect(r.prod_pct).toBeLessThanOrEqual(100);
      expect(Math.abs(r.prod_score_z)).toBeLessThan(9999);
    }
    // an efficient market means most players are Hold; a healthy engine does not flag half the league
    const flagged = rows.filter((r) => r.action_tag && !['hold', 'fade', 'elite_core'].includes(r.action_tag)).length;
    expect(flagged / rows.length).toBeLessThan(0.35);
  });
});
