import type { LeagueFormat, PlayerSeasonRow } from '../types';
import { fpForFormat, xfpForFormat } from '../xfp';
import { blend } from './math';
import type { MetricKey } from './weights';

/** Fewer games than this: the player is scored but never tagged buy/sell (see engine). */
export const MIN_GAMES = 4;

export type MetricValues = Partial<Record<MetricKey, number>>;

export interface Extracted {
  /** Every metric the composite can use, each blended 0.6 recent-6 + 0.4 season. */
  metrics: MetricValues;
  /** PPR-basis blended xFP: used for pool qualification so the pool is identical across formats. */
  xfpPprBlend: number;
  blendedSnap: number | null;
  /** Season-long, format-adjusted per-game values for display (drawer: xFP vs actual FP). */
  xfpSeason: number | null;
  fpSeason: number | null;
}

/**
 * Turn one rolled-up season row into scoring metrics for a league format.
 * xFP and actual points are rebuilt for the format's PPR / TE-premium so they stay comparable.
 * Returns null when there is no xFP at all (nothing to anchor the score on).
 */
export function extractMetrics(r: PlayerSeasonRow, f: Pick<LeagueFormat, 'ppr' | 'tep'>): Extracted | null {
  const xfpPpr = blend(r.xfp_pg_recent, r.xfp_pg);
  if (xfpPpr == null) return null;

  const basis = { ppr: f.ppr, tep: f.tep, position: r.position };
  const recExp = blend(r.rec_exp_pg_recent, r.rec_exp_pg) ?? 0;
  const fpPpr = blend(r.fp_pg_recent, r.fp_pg);
  const rec = blend(r.rec_pg_recent, r.rec_pg) ?? 0;

  const xfp = xfpForFormat(xfpPpr, recExp, basis);
  const fp = fpPpr == null ? null : fpForFormat(fpPpr, rec, basis);

  const metrics: MetricValues = { xfp_pg: xfp };
  if (fp != null) metrics.fpoe = fp - xfp;
  const put = (k: MetricKey, v: number | null) => {
    if (v != null) metrics[k] = v;
  };
  put('epa_per_play', blend(r.epa_per_play_recent, r.epa_per_play));
  put('volume_share', blend(r.volume_share_recent, r.volume_share));
  put('wopr', blend(r.wopr_recent, r.wopr));
  put('rush_xfp_share', blend(r.rush_xfp_share_recent, r.rush_xfp_share));
  const snap = blend(r.snap_pct_recent, r.snap_pct);
  put('snap_pct', snap);

  return {
    metrics,
    xfpPprBlend: xfpPpr,
    blendedSnap: snap,
    xfpSeason: r.xfp_pg == null ? null : xfpForFormat(r.xfp_pg, r.rec_exp_pg ?? 0, basis),
    fpSeason: r.fp_pg == null ? null : fpForFormat(r.fp_pg, r.rec_pg ?? 0, basis),
  };
}

/**
 * Who defines "normal" for a position (the z-score / percentile pool).
 * The Phase 1 doc used starts, dropbacks, carries/g and targets/g; the rollup stores snap share and
 * xFP instead, so those are the proxies: 4+ games and real usage (snaps, or enough xFP).
 */
export function isQualified(r: PlayerSeasonRow, x: Extracted): boolean {
  if (r.games < MIN_GAMES) return false;
  switch (r.position) {
    case 'QB':
      return x.xfpPprBlend >= 8;
    case 'RB':
      return (x.blendedSnap ?? 0) >= 0.3 || x.xfpPprBlend >= 5;
    default: // WR, TE
      return (x.blendedSnap ?? 0) >= 0.4 || x.xfpPprBlend >= 5;
  }
}
