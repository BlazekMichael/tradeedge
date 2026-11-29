import type { Position, TepLevel } from './types';

/**
 * Extra points per TE reception for each FantasyCalc TE-premium level.
 * ASSUMPTION (unverified): te+ = 0.5, te++ = 1.0. Keep in sync with format.ts tepFromBonus.
 */
export const TEP_BONUS: Record<TepLevel, number> = { none: 0, 'te+': 0.5, 'te++': 1 };

interface Basis {
  ppr: number;
  tep: TepLevel;
  position: Position;
}

/**
 * ffopportunity's expected fantasy points are on a full-PPR basis. Rebuild them for the league:
 * remove the reception points a non-PPR league does not award, add the TE premium.
 *   xFP = xFP_ppr - (1 - ppr) * receptions_exp + tep_bonus * receptions_exp   (TE only)
 */
export function xfpForFormat(xfpPpr: number, receptionsExp: number, b: Basis): number {
  const tep = b.position === 'TE' ? TEP_BONUS[b.tep] : 0;
  return xfpPpr - (1 - b.ppr) * receptionsExp + tep * receptionsExp;
}

/** Same adjustment for actual points so xFP and FP stay comparable (FPOE uses both). */
export function fpForFormat(fpPpr: number, receptions: number, b: Basis): number {
  const tep = b.position === 'TE' ? TEP_BONUS[b.tep] : 0;
  return fpPpr - (1 - b.ppr) * receptions + tep * receptions;
}
