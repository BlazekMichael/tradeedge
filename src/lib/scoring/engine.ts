import type { LeagueFormat, Position, PlayerSeasonRow } from '../types';
import { SKILL_POSITIONS } from '../types';
import { clamp, mean, percentileRank, round, shrink, stdev } from './math';
import { extractMetrics, isQualified, MIN_GAMES, type Extracted } from './metrics';
import { dynastyAdjust, OP_WEIGHT, quadrantFor, tagFor, type ActionTag, type Quadrant } from './valueGap';
import type { MetricKey, WeightMap } from './weights';

export interface PlayerInfo {
  sleeper_id: string;
  gsis_id: string | null;
  position: string | null;
  age: number | null;
}

export interface FcValue {
  sleeper_id: string;
  position: string | null;
  value: number;
  trend_30_day: number | null;
  maybe_age: number | null;
}

export interface ScoreRow {
  format_id: number;
  season: number;
  sleeper_id: string;
  position: Position;
  weights_version: number;
  prod_score_z: number;
  prod_pct: number;
  value_pct: number | null;
  overperf_z: number | null;
  value_gap: number | null;
  action_tag: ActionTag | null;
  quadrant: Quadrant | null;
  fc_value: number | null;
  fc_trend_30d: number | null;
  xfp_pg: number;
  fp_pg: number | null;
  epa_per_play: number | null;
  games: number;
  flags: string[];
}

export interface ScoreInput {
  formatId: number;
  format: LeagueFormat;
  season: number;
  weightsVersion: number;
  weights: WeightMap;
  seasonRows: PlayerSeasonRow[];
  players: PlayerInfo[];
  fcValues: FcValue[];
}

/** Players that define "the market" for V_pct: top N by FantasyCalc value, scaled by league size. */
const VALUE_POOL_BASE: Record<Position, number> = { QB: 40, RB: 70, WR: 90, TE: 40 };

const Z_CLIP = 3;
const OP_CLIP = 2;

interface Candidate {
  sleeperId: string;
  row: PlayerSeasonRow;
  x: Extracted;
  qualified: boolean;
  age: number | null;
  flags: string[];
}

function isSkill(p: string | null): p is Position {
  return p === 'QB' || p === 'RB' || p === 'WR' || p === 'TE';
}

export function scoreFormat(input: ScoreInput): ScoreRow[] {
  const { format, weights } = input;

  const byGsis = new Map<string, PlayerInfo>();
  for (const p of input.players) if (p.gsis_id) byGsis.set(p.gsis_id, p);
  const fcById = new Map(input.fcValues.map((v) => [v.sleeper_id, v]));

  // 1. Candidates: season rows that map to a Sleeper player and have an xFP anchor.
  const cands: Record<Position, Candidate[]> = { QB: [], RB: [], WR: [], TE: [] };
  for (const row of input.seasonRows) {
    const p = byGsis.get(row.gsis_id);
    if (!p || !isSkill(row.position)) continue;
    const x = extractMetrics(row, format);
    if (!x) continue;
    const flags: string[] = [];
    const age = p.age ?? fcById.get(p.sleeper_id)?.maybe_age ?? null;
    if (format.is_dynasty && age == null) flags.push('age_missing');
    cands[row.position].push({ sleeperId: p.sleeper_id, row, x, qualified: isQualified(row, x), age, flags });
  }

  // 2. Value pools per position (percentile of FantasyCalc value).
  const valueSorted: Record<Position, number[]> = { QB: [], RB: [], WR: [], TE: [] };
  for (const pos of SKILL_POSITIONS) {
    const size = Math.max(1, Math.round((VALUE_POOL_BASE[pos] * format.num_teams) / 12));
    const vals = input.fcValues
      .filter((v) => (isSkill(v.position) ? v.position : null) === pos)
      .map((v) => v.value)
      .sort((a, b) => b - a)
      .slice(0, size);
    valueSorted[pos] = vals.sort((a, b) => a - b);
  }
  // FantasyCalc positions: fall back to the Sleeper position when FC omits it.
  const posById = new Map(input.players.map((p) => [p.sleeper_id, p.position]));
  for (const pos of SKILL_POSITIONS) {
    if (valueSorted[pos].length > 0) continue;
    const size = Math.max(1, Math.round((VALUE_POOL_BASE[pos] * format.num_teams) / 12));
    valueSorted[pos] = input.fcValues
      .filter((v) => posById.get(v.sleeper_id) === pos)
      .map((v) => v.value)
      .sort((a, b) => b - a)
      .slice(0, size)
      .sort((a, b) => a - b);
  }

  const out: ScoreRow[] = [];

  for (const pos of SKILL_POSITIONS) {
    const list = cands[pos];
    const pool = list.filter((c) => c.qualified);
    if (pool.length < 5) continue; // too few to define "normal"; skip rather than emit noise

    // 3. Pool mean / sd per metric (qualified players only).
    const stats = new Map<MetricKey, { m: number; s: number }>();
    const posWeights = weights[pos];
    const keys = Object.keys(posWeights) as MetricKey[];
    for (const k of keys) {
      const vals = pool.map((c) => c.x.metrics[k]).filter((v): v is number => v != null);
      if (vals.length >= 5) stats.set(k, { m: mean(vals), s: stdev(vals) });
    }

    const z = (c: Candidate, k: MetricKey): number | null => {
      const st = stats.get(k);
      const v = c.x.metrics[k];
      if (!st || v == null) return null;
      const raw = st.s > 1e-9 ? (v - st.m) / st.s : 0;
      return shrink(clamp(raw, -Z_CLIP, Z_CLIP), c.row.games);
    };

    const composite = (c: Candidate): number | null => {
      let num = 0;
      let den = 0;
      for (const k of keys) {
        const zv = z(c, k);
        if (zv == null) continue;
        const w = posWeights[k] ?? 0;
        num += w * zv;
        den += w;
      }
      return den > 0 && z(c, 'xfp_pg') != null ? num / den : null;
    };

    // P is ranked against the same number of players V uses (top N), so both percentiles mean
    // "rank among fantasy-relevant players". Ranking P against every qualified player instead
    // made fringe starters look elite next to a value pool that excludes them.
    const poolSize = Math.max(1, Math.round((VALUE_POOL_BASE[pos] * format.num_teams) / 12));
    const poolComposites = pool
      .map(composite)
      .filter((v): v is number => v != null)
      .sort((a, b) => b - a)
      .slice(0, poolSize)
      .sort((a, b) => a - b);

    for (const c of list) {
      const comp = composite(c);
      if (comp == null) continue;
      const flags = [...c.flags];

      const pRaw = percentileRank(poolComposites, comp);
      const pPct = format.is_dynasty ? dynastyAdjust(pRaw, pos, c.age) : pRaw;

      const fc = fcById.get(c.sleeperId);
      const vPct = fc ? percentileRank(valueSorted[pos], fc.value) : null;
      if (!fc) flags.push('no_value');

      const opZ = z(c, 'fpoe');
      const op = opZ == null ? 0 : clamp(opZ, -OP_CLIP, OP_CLIP);

      let gap: number | null = null;
      let tag: ActionTag | null = null;
      let quad: Quadrant | null = null;
      if (vPct != null) {
        gap = pPct - vPct - OP_WEIGHT * op;
        tag = tagFor(gap, pPct, vPct);
        quad = quadrantFor(pPct, vPct);
        if (c.row.games < MIN_GAMES) {
          flags.push('low_sample');
          tag = 'hold';
        } else if (!c.qualified) {
          flags.push('low_usage');
          if (tag !== 'fade') tag = 'hold';
        }
      } else if (c.row.games < MIN_GAMES) {
        flags.push('low_sample');
      }

      const xfp = c.x.metrics.xfp_pg!;
      const fpoe = c.x.metrics.fpoe;
      out.push({
        format_id: input.formatId,
        season: input.season,
        sleeper_id: c.sleeperId,
        position: pos,
        weights_version: input.weightsVersion,
        prod_score_z: round(comp, 3),
        prod_pct: round(pPct, 2),
        value_pct: vPct == null ? null : round(vPct, 2),
        overperf_z: opZ == null ? null : round(opZ, 3),
        value_gap: gap == null ? null : round(gap, 2),
        action_tag: tag,
        quadrant: quad,
        fc_value: fc ? fc.value : null,
        fc_trend_30d: fc ? fc.trend_30_day : null,
        xfp_pg: round(xfp, 2),
        fp_pg: fpoe == null ? null : round(xfp + fpoe, 2),
        epa_per_play: c.x.metrics.epa_per_play == null ? null : round(c.x.metrics.epa_per_play, 3),
        games: c.row.games,
        flags,
      });
    }
  }
  return out;
}
