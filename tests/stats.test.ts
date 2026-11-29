import { describe, expect, it } from 'vitest';
import { buildWeekRows } from '@/lib/ingest/weekRows';
import { rollupSeason } from '@/lib/ingest/rollup';
import type { PlayerWeekRow } from '@/lib/types';

const stat = (o: Record<string, string>) => ({
  season_type: 'REG', position: 'WR', team: 'AAA', carries: '0', targets: '0', attempts: '0',
  sacks_suffered: '0', receptions: '0', ...o,
});

describe('buildWeekRows', () => {
  it('merges stats + xFP + snaps and derives carry share from team totals', () => {
    const rows = buildWeekRows({
      season: 2026,
      stats: [
        stat({ player_id: '00-0000001', week: '1', position: 'RB', carries: '15', targets: '4', receptions: '3', target_share: '0.2', rushing_epa: '1.5', fantasy_points_ppr: '14.2' }),
        stat({ player_id: '00-0000002', week: '1', position: 'QB', carries: '5', attempts: '30', sacks_suffered: '2', passing_epa: '6.4' }),
        stat({ player_id: '00-0000003', week: '1', position: 'WR', targets: '8', receptions: '5', wopr: '0.7', receiving_epa: 'NA' }),
        stat({ player_id: '00-0000004', week: '1', position: 'K' }), // non-skill: dropped
        stat({ player_id: '00-0000005', week: '2', season_type: 'POST', position: 'WR' }), // postseason: dropped
      ],
      ep: [{ week: '1', player_id: '00-0000001', total_fantasy_points_exp: '12.345', rush_fantasy_points_exp: '8', rec_fantasy_points_exp: '4.3', pass_fantasy_points_exp: '0', receptions_exp: '3.1' }],
      snaps: [{ game_type: 'REG', week: '1', pfr_player_id: 'RB01', offense_pct: '0.72', offense_snaps: '48' }],
      pfrToGsis: new Map([['RB01', '00-0000001']]),
    });

    expect(rows.map((r) => r.gsis_id)).toEqual(['00-0000001', '00-0000002', '00-0000003']);
    const rb = rows[0];
    expect(rb.rush_share).toBe(0.75); // 15 of the team's 20 carries
    expect(rb.total_fantasy_points_exp).toBe(12.35);
    expect(rb.receptions_exp).toBe(3.1);
    expect(rb.snap_pct).toBe(0.72);
    expect(rows[1].dropbacks).toBe(32); // attempts + sacks
    expect(rows[1].total_fantasy_points_exp).toBeNull(); // no ep row -> null, not 0
    expect(rows[2].receiving_epa).toBeNull(); // "NA" -> null
    expect(rows[2].snap_pct).toBeNull();
  });
});

const wk = (week: number, o: Partial<PlayerWeekRow> = {}): PlayerWeekRow => ({
  season: 2026, week, gsis_id: '00-0000009', team: 'AAA', position: 'WR',
  targets: 8, carries: 0, receptions: 5, attempts: 0, dropbacks: 0,
  target_share: 0.25, air_yards_share: 0.3, wopr: 0.6, rush_share: null,
  snap_pct: 0.8, offense_snaps: 50, passing_epa: null, rushing_epa: null, receiving_epa: 4,
  fantasy_points_ppr: 14, total_fantasy_points_exp: 12, pass_fantasy_points_exp: 0,
  rush_fantasy_points_exp: 0, rec_fantasy_points_exp: 12, receptions_exp: 5, ...o,
});

describe('rollupSeason', () => {
  it('separates season vs last-6 metrics and uses ratio-of-sums for EPA', () => {
    const rows: PlayerWeekRow[] = [];
    for (let w = 1; w <= 10; w++) {
      rows.push(wk(w, w <= 4 ? { total_fantasy_points_exp: 6, fantasy_points_ppr: 6, targets: 4, receiving_epa: 0 } : {}));
    }
    const [r] = rollupSeason(rows);
    expect(r.games).toBe(10);
    expect(r.recent_games).toBe(6);
    expect(r.as_of_week).toBe(10);
    expect(r.xfp_pg_recent).toBe(12);
    expect(r.xfp_pg).toBe(9.6); // (4*6 + 6*12) / 10
    // season EPA/target = total epa 24 / total targets (16 + 48) = 0.375
    expect(r.epa_per_play).toBe(0.375);
    expect(r.epa_per_play_recent).toBe(0.5);
  });

  it('skips players with no usage and ignores missing xFP in per-game averages', () => {
    const rows = [
      wk(1, { total_fantasy_points_exp: null }),
      wk(2),
      wk(1, { gsis_id: '00-0000010', targets: 0, receptions: 0 }),
    ];
    const out = rollupSeason(rows);
    expect(out).toHaveLength(1);
    expect(out[0].games).toBe(2);
    expect(out[0].xfp_pg).toBe(12); // only the week that has an ep row
  });

  it('computes position-specific volume, QB rushing share and RB blend', () => {
    const qb = wk(1, { gsis_id: 'q', position: 'QB', attempts: 30, dropbacks: 32, targets: 0, passing_epa: 6.4, total_fantasy_points_exp: 20, rush_fantasy_points_exp: 5, wopr: null, target_share: null });
    const rb = wk(1, { gsis_id: 'r', position: 'RB', carries: 15, targets: 4, rush_share: 0.8, target_share: 0.2, rushing_epa: 3 });
    const out = Object.fromEntries(rollupSeason([qb, rb]).map((r) => [r.gsis_id, r]));
    expect(out.q.rush_xfp_share).toBe(0.25);
    expect(out.q.epa_per_play).toBe(0.2); // 6.4 / 32 dropbacks
    expect(out.q.volume_share).toBeNull();
    expect(out.r.volume_share).toBe(0.5); // 0.5*0.8 + 0.5*0.2
    expect(out.r.epa_per_play).toBe(0.2); // 3 / 15 carries
  });
});
