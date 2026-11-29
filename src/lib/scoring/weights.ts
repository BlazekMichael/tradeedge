import { SKILL_POSITIONS, type Position } from '../types';

export type MetricKey =
  | 'xfp_pg'
  | 'epa_per_play'
  | 'volume_share'
  | 'wopr'
  | 'rush_xfp_share'
  | 'snap_pct'
  | 'fpoe';

export type WeightMap = Record<Position, Partial<Record<MetricKey, number>>>;

/** Version 1: mirrors the seed in migration 0001 (a test keeps the two in sync). */
export const DEFAULT_WEIGHTS_V1: WeightMap = {
  QB: { xfp_pg: 0.45, epa_per_play: 0.3, rush_xfp_share: 0.15, fpoe: 0.1 },
  RB: { xfp_pg: 0.5, volume_share: 0.25, epa_per_play: 0.1, snap_pct: 0.1, fpoe: 0.05 },
  WR: { xfp_pg: 0.45, wopr: 0.25, epa_per_play: 0.15, snap_pct: 0.1, fpoe: 0.05 },
  TE: { xfp_pg: 0.45, volume_share: 0.25, snap_pct: 0.15, epa_per_play: 0.1, fpoe: 0.05 },
};

const KNOWN = new Set<string>(['xfp_pg', 'epa_per_play', 'volume_share', 'wopr', 'rush_xfp_share', 'snap_pct', 'fpoe']);

export interface WeightRow {
  version: number;
  position: string;
  metric: string;
  weight: number | string;
}

/** Pick a weights version (default: newest) from scoring_weights rows and validate it. */
export function weightsFromRows(rows: WeightRow[], version?: number): { version: number; weights: WeightMap } {
  if (rows.length === 0) throw new Error('scoring_weights is empty');
  const v = version ?? Math.max(...rows.map((r) => Number(r.version)));
  const weights: WeightMap = { QB: {}, RB: {}, WR: {}, TE: {} };
  for (const r of rows) {
    if (Number(r.version) !== v) continue;
    if (!KNOWN.has(r.metric)) throw new Error(`Unknown scoring metric "${r.metric}" in weights v${v}`);
    if (!(r.position in weights)) continue;
    weights[r.position as Position][r.metric as MetricKey] = Number(r.weight);
  }
  for (const pos of SKILL_POSITIONS) {
    const entries = Object.entries(weights[pos]);
    const sum = entries.reduce((a, [, w]) => a + (w as number), 0);
    if (entries.length === 0) throw new Error(`No weights for ${pos} in version ${v}`);
    if (Math.abs(sum - 1) > 0.001) throw new Error(`Weights for ${pos} v${v} sum to ${sum.toFixed(3)}, expected 1`);
    if (weights[pos].xfp_pg == null) throw new Error(`Weights for ${pos} v${v} must include xfp_pg`);
  }
  return { version: v, weights };
}
