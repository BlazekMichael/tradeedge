import type { Position } from '../types';
import { effValue, isPlayer, type Asset, type PlayerAsset } from './types';

/** Which positions may fill each Sleeper roster slot. Kickers, defenses and IDP slots are ignored. */
export const ELIGIBLE: Record<string, Position[]> = {
  QB: ['QB'],
  RB: ['RB'],
  WR: ['WR'],
  TE: ['TE'],
  FLEX: ['RB', 'WR', 'TE'],
  WRRB_FLEX: ['WR', 'RB'],
  REC_FLEX: ['WR', 'TE'],
  SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'],
};

export function startingSlots(rosterPositions: string[]): string[] {
  return rosterPositions
    .filter((s) => ELIGIBLE[s])
    // strict slots first, then the flexible ones, widest last
    .sort((a, b) => ELIGIBLE[a].length - ELIGIBLE[b].length);
}

/**
 * Best lineup by market value: fill the narrowest slots first, each with the most valuable
 * eligible player left. Greedy is exact for strict slots and near-optimal for flex slots.
 */
export function bestLineup(assets: Asset[], rosterPositions: string[]): PlayerAsset[] {
  const pool = assets.filter(isPlayer).sort((a, b) => effValue(b) - effValue(a) || a.id.localeCompare(b.id));
  const used = new Set<string>();
  const out: PlayerAsset[] = [];
  for (const slot of startingSlots(rosterPositions)) {
    const ok = ELIGIBLE[slot];
    const pick = pool.find((a) => !used.has(a.id) && ok.includes(a.position));
    if (pick) {
      used.add(pick.id);
      out.push(pick);
    }
  }
  return out;
}

export const lineupValue = (assets: Asset[], rosterPositions: string[]): number =>
  bestLineup(assets, rosterPositions).reduce((s, a) => s + effValue(a), 0);
