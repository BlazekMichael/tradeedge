import { ELIGIBLE, startingSlots } from './lineup';
import { isPlayer, type Asset, type PlayerAsset } from './types';

/** Share of normal output expected from each injury designation. Out-type designations cannot start. */
export function availability(injury: string | null): { factor: number; label: string | null } {
  const s = (injury ?? '').trim().toLowerCase();
  if (!s) return { factor: 1, label: null };
  if (['out', 'ir', 'pup', 'sus', 'suspended', 'na', 'cov', 'dnr', 'inactive'].includes(s)) return { factor: 0, label: injury };
  if (s === 'doubtful') return { factor: 0.25, label: injury };
  if (s === 'questionable') return { factor: 0.9, label: injury };
  return { factor: 0.95, label: injury };
}

/** Points per game this ranking is based on: expected points lead (usage is steadier), actual points temper it. */
export function basePoints(a: Asset): number | null {
  const fp = a.fpPg ?? null;
  const xfp = a.xfpPg ?? null;
  if (fp != null && xfp != null) return 0.6 * xfp + 0.4 * fp;
  return xfp ?? fp;
}

export interface Ranked {
  asset: PlayerAsset;
  points: number | null;
  adj: number;
  note: string | null;
  out: boolean;
  /** This week's opponent, how soft (above 1) or tough (below 1) it is for his position, and his role trend. */
  opp: string | null;
  oppRatio: number | null;
  trend: 'rising' | 'steady' | 'falling' | null;
  notes: string[];
}

export function rankPlayer(a: PlayerAsset): Ranked {
  const av = availability(a.injury);
  const base = basePoints(a);
  // No stats (rookies, returning players): fall back to a small value-based guess so they still sort sensibly.
  const pts = base ?? a.value / 700;
  // With context, the week multiplier covers availability, this week's matchup and the recent role trend together.
  const mult = a.context ? a.context.weekMult : av.factor;
  return {
    asset: a,
    points: base,
    adj: pts * mult,
    note: av.label,
    out: av.factor === 0,
    opp: a.context?.opp ?? null,
    oppRatio: a.context?.oppRatio ?? null,
    trend: a.context?.trend ?? null,
    notes: a.context?.notes ?? [],
  };
}

export interface SlotPick { slot: string; pick: Ranked | null; swap: Ranked | null }
export interface StartSit {
  slots: SlotPick[];
  bench: Ranked[];
  /** Starters who are hurt, with the best healthy bench replacement for the same slot, if any. */
  alerts: Array<{ player: Ranked; replacement: Ranked | null }>;
  /** Injured players anywhere on the roster (starters, bench, IR) for the injury report. */
  injured: Ranked[];
}

/**
 * Best lineup by usage and recent scoring (not matchups, which are not tracked), with each starter's closest
 * bench challenger (within 10%) and an injury report. Narrow slots are filled before flex slots.
 */
export function startSit(assets: Asset[], rosterPositions: string[]): StartSit {
  const all = assets.filter(isPlayer).filter((a) => (a.rosterSlot ?? 'active') === 'active').map(rankPlayer);
  const pool = [...all].sort((a, b) => b.adj - a.adj || b.asset.value - a.asset.value || a.asset.id.localeCompare(b.asset.id));
  const used = new Set<string>();
  const slots: SlotPick[] = [];
  for (const slot of startingSlots(rosterPositions)) {
    const ok = ELIGIBLE[slot];
    const pick = pool.find((r) => !used.has(r.asset.id) && !r.out && ok.includes(r.asset.position)) ?? null;
    if (pick) used.add(pick.asset.id);
    slots.push({ slot, pick, swap: null });
  }
  const bench = pool.filter((r) => !used.has(r.asset.id));
  for (const sp of slots) {
    if (!sp.pick) continue;
    const ok = ELIGIBLE[sp.slot];
    sp.swap = bench.find((b) => !b.out && ok.includes(b.asset.position) && b.adj >= sp.pick!.adj * 0.9) ?? null;
  }
  const alerts = slots
    .filter((sp) => sp.pick && sp.pick.note)
    .map((sp) => ({ player: sp.pick!, replacement: bench.find((b) => !b.out && !b.note && ELIGIBLE[sp.slot].includes(b.asset.position)) ?? null }));
  const injured = assets.filter(isPlayer).map(rankPlayer).filter((r) => r.note).sort((a, b) => b.asset.value - a.asset.value);
  return { slots, bench, alerts, injured };
}
