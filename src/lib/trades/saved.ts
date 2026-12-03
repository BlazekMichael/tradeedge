import { sumSorted } from './engine';
import type { Asset } from './types';

export const STATUSES = ['idea', 'proposed', 'accepted', 'declined'] as const;
export type SavedStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<SavedStatus, string> = { idea: 'Idea', proposed: 'Proposed', accepted: 'Accepted', declined: 'Declined' };

export interface Snapshot {
  /** Market value of every asset in the deal on the day it was saved. */
  values: Record<string, number>;
}

export interface SavedRow {
  give_ids: string[];
  get_ids: string[];
  value_delta_pct: number | null;
  status: SavedStatus;
  snapshot: Snapshot | null;
}

export type Validity = 'valid' | 'changed' | 'invalid';

export interface ValidityReport {
  state: Validity;
  reasons: string[];
  /** Current market gap (percent) with today's values, when every asset is still in place. */
  nowDeltaPct: number | null;
}

/** A value move of this share of the old value counts as a change worth mentioning. */
export const VALUE_MOVE = 0.15;
/** Or the market gap between the two sides drifting by this many points. */
export const DELTA_DRIFT = 5;

/**
 * Compares a saved deal to the league today. Invalid = someone moved: an asset is no longer where the
 * deal needs it. Changed = still possible, but the market has moved since you saved it.
 * Only open deals (idea, proposed) are worth re-checking; finished ones are history.
 */
export function checkSaved(
  s: SavedRow,
  mine: Map<string, Asset>,
  theirs: Map<string, Asset> | null,
  nameOf: (id: string) => string,
): ValidityReport {
  if (s.status === 'accepted' || s.status === 'declined') return { state: 'valid', reasons: [], nowDeltaPct: null };

  const reasons: string[] = [];
  if (!theirs) reasons.push('The other team is no longer in the league data.');
  for (const id of s.give_ids) if (!mine.has(id)) reasons.push(`${nameOf(id)} is no longer on your roster.`);
  if (theirs) for (const id of s.get_ids) if (!theirs.has(id)) reasons.push(`${nameOf(id)} is no longer on their roster.`);
  if (reasons.length) return { state: 'invalid', reasons, nowDeltaPct: null };

  const give = s.give_ids.map((id) => mine.get(id)!);
  const get = s.get_ids.map((id) => theirs!.get(id)!);
  const gv = sumSorted(give.map((a) => a.value));
  const rv = sumSorted(get.map((a) => a.value));
  const nowDelta = Math.round(1000 * ((rv - gv) / Math.max(rv, gv, 1))) / 10;

  const changes: string[] = [];
  const before = s.snapshot?.values ?? {};
  for (const a of [...give, ...get]) {
    const old = before[a.id];
    if (old != null && old > 0 && Math.abs(a.value - old) / old >= VALUE_MOVE) {
      changes.push(`${a.name}'s value ${a.value > old ? 'rose' : 'fell'} from ${old} to ${a.value}.`);
    }
  }
  if (s.value_delta_pct != null && Math.abs(nowDelta - Number(s.value_delta_pct)) >= DELTA_DRIFT) {
    changes.push(`The market gap moved from ${Number(s.value_delta_pct).toFixed(1)}% to ${nowDelta.toFixed(1)}%.`);
  }
  return changes.length ? { state: 'changed', reasons: changes, nowDeltaPct: nowDelta } : { state: 'valid', reasons: [], nowDeltaPct: nowDelta };
}
