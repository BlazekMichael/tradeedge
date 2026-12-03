import type { Asset } from './types';

export interface FcPickRow {
  name: string;
  value: number;
}

export interface ParsedPick {
  season: number;
  round: number;
  /** Exact draft slot inside the round ("2026 Pick 1.05" is slot 5), or null. */
  slot: number | null;
  tier: 'early' | 'mid' | 'late' | null;
  value: number;
}

const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
export const roundLabel = (r: number) => ORD[r] ?? `${r}th`;

/**
 * FantasyCalc names picks either by exact slot ("2026 Pick 1.05"), by tier ("2027 Mid 1st") or
 * plainly ("2028 2nd"). Anything else is ignored rather than guessed at.
 */
export function parsePickName(name: string): Omit<ParsedPick, 'value'> | null {
  const n = name.trim();
  let m = /^(\d{4})\s+pick\s+(\d{1,2})\.(\d{1,2})$/i.exec(n);
  if (m) return { season: +m[1], round: +m[2], slot: +m[3], tier: null };
  m = /^(\d{4})\s+(early|mid|late)\s+(\d{1,2})(?:st|nd|rd|th)$/i.exec(n);
  if (m) return { season: +m[1], round: +m[3], slot: null, tier: m[2].toLowerCase() as 'early' | 'mid' | 'late' };
  m = /^(\d{4})\s+(\d{1,2})(?:st|nd|rd|th)(?:\s+round)?(?:\s+pick)?$/i.exec(n);
  if (m) return { season: +m[1], round: +m[2], slot: null, tier: null };
  return null;
}

export type PickValuer = (season: number, round: number, slot: number, numTeams: number) => number | null;

/** Looks a pick up by slot, then tier, then the plain round value. Returns null when FantasyCalc has nothing. */
export function buildPickValuer(rows: FcPickRow[]): PickValuer {
  const by = new Map<string, ParsedPick[]>();
  for (const r of rows) {
    const p = parsePickName(r.name);
    if (!p || !Number.isFinite(r.value) || r.value <= 0) continue;
    const k = `${p.season}:${p.round}`;
    const list = by.get(k) ?? [];
    list.push({ ...p, value: r.value });
    by.set(k, list);
  }
  return (season, round, slot, numTeams) => {
    const list = by.get(`${season}:${round}`);
    if (!list) return null;

    const slotted = list.filter((e) => e.slot != null);
    if (slotted.length) {
      const max = Math.max(...slotted.map((e) => e.slot!));
      const target = Math.min(max, Math.max(1, Math.ceil((slot / Math.max(numTeams, 1)) * max)));
      const best = [...slotted].sort((a, b) => Math.abs(a.slot! - target) - Math.abs(b.slot! - target) || a.slot! - b.slot!)[0];
      return best.value;
    }
    const tier = slot <= numTeams / 3 ? 'early' : slot <= (2 * numTeams) / 3 ? 'mid' : 'late';
    const tiered = list.find((e) => e.tier === tier);
    if (tiered) return tiered.value;
    const plain = list.find((e) => e.slot == null && e.tier == null);
    if (plain) return plain.value;
    const anyTier = list.filter((e) => e.tier);
    if (anyTier.length) return anyTier.reduce((s, e) => s + e.value, 0) / anyTier.length;
    return null;
  };
}

/** Weakest team picks first: slot 1 is the team with the lowest lineup value. */
export function projectedSlots(teams: Array<{ rosterId: number; lineup: number }>): Map<number, number> {
  const sorted = [...teams].sort((a, b) => a.lineup - b.lineup || a.rosterId - b.rosterId);
  return new Map(sorted.map((t, i) => [t.rosterId, i + 1]));
}

export const pickAssetId = (season: number, round: number, originalRosterId: number) => `pk${season}r${round}o${originalRosterId}`;

export interface PickOwnership {
  season: number;
  round: number;
  original_roster_id: number;
  current_roster_id: number;
}

/** One asset per pick that has a market value, grouped by the roster that owns it now. */
export function makePickAssets(args: {
  picks: PickOwnership[];
  nameOf: (rosterId: number) => string;
  slotOf: Map<number, number>;
  numTeams: number;
  valuer: PickValuer;
}): Map<number, Asset[]> {
  const out = new Map<number, Asset[]>();
  for (const p of args.picks) {
    const slot = args.slotOf.get(p.original_roster_id) ?? Math.ceil(args.numTeams / 2);
    const v = args.valuer(p.season, p.round, slot, args.numTeams);
    if (v == null || v <= 0) continue;
    const via = p.original_roster_id !== p.current_roster_id ? ` via ${args.nameOf(p.original_roster_id)}` : '';
    const asset: Asset = {
      id: pickAssetId(p.season, p.round, p.original_roster_id),
      name: `${p.season} ${roundLabel(p.round)}${via}`,
      position: 'PICK',
      team: null,
      age: null,
      injury: null,
      value: Math.round(v),
      tag: null,
      gap: null,
      prod_pct: null,
      value_pct: null,
      games: null,
      flags: [],
      pick: { season: p.season, round: p.round, slot, originalRosterId: p.original_roster_id },
    };
    const list = out.get(p.current_roster_id) ?? [];
    list.push(asset);
    out.set(p.current_roster_id, list);
  }
  return out;
}
