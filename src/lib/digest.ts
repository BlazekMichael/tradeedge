export type Direction = 'buy' | 'sell';

const BUY = new Set(['buy', 'strong_buy']);
const SELL = new Set(['sell', 'strong_sell']);

export const directionOf = (tag: string | null | undefined): Direction | null =>
  tag && BUY.has(tag) ? 'buy' : tag && SELL.has(tag) ? 'sell' : null;

export interface RosterNow {
  id: string;
  name: string;
  position: string;
  tag: string | null;
  value: number;
}

export interface Snapshot {
  taken_at: string;
  players: Record<string, { t: string | null; v: number }>;
}

export interface FlagChange {
  id: string;
  name: string;
  position: string;
  direction: Direction;
  /** True when the player was not on the roster at the baseline. */
  newToRoster: boolean;
}

export interface Mover {
  id: string;
  name: string;
  position: string;
  from: number;
  to: number;
  pct: number;
}

export interface Digest {
  /** When the comparison starts, or null if there is nothing to compare against yet. */
  since: string | null;
  source: 'history' | 'snapshot' | 'none';
  newFlags: FlagChange[];
  risers: Mover[];
  fallers: Mover[];
}

export const SNAPSHOT_EVERY_DAYS = 6;
export const BASELINE_MIN_DAYS = 5;
/** Ignore moves on players too cheap for a 15% swing to mean anything. */
export const MOVER_MIN_VALUE = 400;
export const MOVER_MIN_PCT = 12;
export const MOVER_LIMIT = 3;

const DAY = 86_400_000;
const days = (from: string, now: Date) => (now.getTime() - new Date(from).getTime()) / DAY;

/** Take a new snapshot when the newest one is old enough (or there is none). */
export function shouldSnapshot(latestTakenAt: string | null, now: Date): boolean {
  return latestTakenAt == null || days(latestTakenAt, now) >= SNAPSHOT_EVERY_DAYS;
}

/** The newest snapshot that is at least a few days old: young ones would only show noise. */
export function pickBaseline(snaps: Snapshot[], now: Date): Snapshot | null {
  return [...snaps]
    .filter((s) => days(s.taken_at, now) >= BASELINE_MIN_DAYS)
    .sort((a, b) => b.taken_at.localeCompare(a.taken_at))[0] ?? null;
}

export function toSnapshotPlayers(roster: RosterNow[]): Snapshot['players'] {
  return Object.fromEntries(roster.map((p) => [p.id, { t: p.tag, v: p.value }]));
}

/**
 * What changed on my roster since the baseline. Value moves come from FantasyCalc's own history when it
 * reaches back far enough (`history`), otherwise from the stored snapshot. Flag changes need a snapshot,
 * because past tags are not kept anywhere else.
 */
export function buildDigest(
  roster: RosterNow[],
  baseline: Snapshot | null,
  history: { asOf: string; values: Map<string, number> } | null,
): Digest {
  const newFlags: FlagChange[] = [];
  if (baseline) {
    for (const p of roster) {
      const now = directionOf(p.tag);
      if (!now) continue;
      const was = baseline.players[p.id];
      if (!was) newFlags.push({ id: p.id, name: p.name, position: p.position, direction: now, newToRoster: true });
      else if (directionOf(was.t) !== now) newFlags.push({ id: p.id, name: p.name, position: p.position, direction: now, newToRoster: false });
    }
  }

  const before = (id: string): number | null => history?.values.get(id) ?? baseline?.players[id]?.v ?? null;
  const movers: Mover[] = [];
  for (const p of roster) {
    const from = before(p.id);
    if (from == null || from < MOVER_MIN_VALUE) continue;
    const pct = (100 * (p.value - from)) / from;
    if (Math.abs(pct) >= MOVER_MIN_PCT) movers.push({ id: p.id, name: p.name, position: p.position, from, to: p.value, pct: Math.round(pct * 10) / 10 });
  }
  const byImpact = (a: Mover, b: Mover) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from) || a.id.localeCompare(b.id);
  const risers = movers.filter((m) => m.pct > 0).sort(byImpact).slice(0, MOVER_LIMIT);
  const fallers = movers.filter((m) => m.pct < 0).sort(byImpact).slice(0, MOVER_LIMIT);

  const sortFlags = (a: FlagChange, b: FlagChange) => a.direction.localeCompare(b.direction) || a.name.localeCompare(b.name);
  const usedHistory = history != null && history.values.size > 0;
  return {
    since: usedHistory ? history!.asOf : baseline?.taken_at ?? null,
    source: usedHistory ? 'history' : baseline ? 'snapshot' : 'none',
    newFlags: newFlags.sort(sortFlags),
    risers,
    fallers,
  };
}


/** True when there is anything worth showing. */
export const digestHasNews = (d: Digest) => d.newFlags.length + d.risers.length + d.fallers.length > 0;
