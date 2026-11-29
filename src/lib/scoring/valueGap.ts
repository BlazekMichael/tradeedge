import { clamp } from './math';
import type { Position } from '../types';

export type ActionTag = 'strong_buy' | 'buy' | 'hold' | 'sell' | 'strong_sell' | 'elite_core' | 'fade';
export type Quadrant = 'buy_low' | 'sell_high' | 'elite_core' | 'fade';

/** Weight of the regression term in Gap = (P - V) - OP_WEIGHT * OP. */
export const OP_WEIGHT = 8;

/**
 * Dynasty age adjustment in percentile points (Phase 1 section 3.3). Age is floored to a whole
 * year; "per year over N" counts whole years past N.
 */
export function agePoints(position: Position, age: number | null): number {
  if (age == null || !Number.isFinite(age)) return 0;
  const a = Math.floor(age);
  switch (position) {
    case 'QB':
      if (a < 25) return 3;
      return a > 33 ? -3 * (a - 33) : 0;
    case 'RB':
      if (a <= 23) return 4;
      if (a <= 25) return 2;
      return a > 26 ? -5 * (a - 26) : 0;
    case 'WR':
      if (a <= 23) return 4;
      if (a <= 26) return 2;
      return a > 28 ? -4 * (a - 28) : 0;
    case 'TE':
      if (a <= 24) return 3;
      return a > 29 ? -4 * (a - 29) : 0;
  }
}

/** P_pct_dyn = 0.7 * P + 0.3 * clamp(P + AgePoints, 0, 100). Redraft skips this. */
export function dynastyAdjust(pPct: number, position: Position, age: number | null): number {
  return 0.7 * pPct + 0.3 * clamp(pPct + agePoints(position, age), 0, 100);
}

/**
 * Buy tags need at least this much market value. Below it the player is outside FantasyCalc's
 * relevant pool: nothing to "buy low", and the gap is inflated by the value scale bottoming at 0.
 */
export const MIN_BUY_VALUE_PCT = 5;

/** Phase 1 section 3.6, evaluated in this order. The P/V floors stop "cheap because bad" flags. */
export function tagFor(gap: number, pPct: number, vPct: number): ActionTag {
  const tradable = vPct >= MIN_BUY_VALUE_PCT;
  if (gap >= 25 && pPct >= 50 && tradable) return 'strong_buy';
  if (gap >= 12 && gap < 25 && pPct >= 40 && tradable) return 'buy';
  if (gap <= -25 && vPct >= 50) return 'strong_sell';
  if (gap > -25 && gap <= -12 && vPct >= 40) return 'sell';
  if (pPct >= 75 && vPct >= 75 && Math.abs(gap) < 12) return 'elite_core';
  if (pPct < 40 && vPct < 40) return 'fade';
  return 'hold';
}

/** Scatter quadrant: x = production percentile, y = value percentile, split at 50. */
export function quadrantFor(pPct: number, vPct: number): Quadrant {
  const highP = pPct >= 50;
  const highV = vPct >= 50;
  if (highP && !highV) return 'buy_low';
  if (!highP && highV) return 'sell_high';
  return highP ? 'elite_core' : 'fade';
}
