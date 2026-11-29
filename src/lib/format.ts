import type { LeagueFormat, ScoringFormatRow, TepLevel } from './types';

/** The slice of a Sleeper league object we read. */
export interface SleeperLeagueLike {
  settings?: { type?: number; num_teams?: number } | null;
  roster_positions?: string[] | null;
  scoring_settings?: Record<string, number> | null;
}

export interface DetectedFormat {
  format: LeagueFormat;
  /** Fields that did not match a FantasyCalc-supported value exactly and were snapped. */
  approximated: Array<keyof LeagueFormat>;
}

const TEAM_OPTIONS = [8, 10, 12, 14] as const;
const PPR_OPTIONS = [0, 0.5, 1] as const;

/** Nearest option; ties go to the larger one (a 11-team league is closer to 12 than 10 in practice). */
function snapNearest<T extends number>(v: number, options: readonly T[]): T {
  let best = options[0];
  let bestDist = Infinity;
  for (const o of options) {
    const d = Math.abs(o - v);
    if (d < bestDist || (d === bestDist && o > best)) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Sleeper's `bonus_rec_te` is points per TE reception.
 * ASSUMPTION (unverified): FantasyCalc's "te+" = +0.5/rec and "te++" = +1.0/rec.
 * Confirm against FantasyCalc before relying on TEP values.
 */
export function tepFromBonus(bonus: number): TepLevel {
  if (!(bonus > 0)) return 'none';
  return bonus < 0.75 ? 'te+' : 'te++';
}

export function detectFormat(league: SleeperLeagueLike): DetectedFormat {
  const approximated: Array<keyof LeagueFormat> = [];

  // Sleeper settings.type: 0 = redraft, 1 = keeper, 2 = dynasty. Keeper is priced like redraft.
  const is_dynasty = league.settings?.type === 2;

  const slots = league.roster_positions ?? [];
  const qbSlots = slots.filter((p) => p === 'QB').length;
  const num_qbs: 1 | 2 = slots.includes('SUPER_FLEX') || qbSlots >= 2 ? 2 : 1;

  const rawTeams = league.settings?.num_teams ?? 12;
  const num_teams = snapNearest(rawTeams, TEAM_OPTIONS);
  if (num_teams !== rawTeams) approximated.push('num_teams');

  const rawPpr = league.scoring_settings?.rec ?? 0;
  const ppr = snapNearest(rawPpr, PPR_OPTIONS);
  if (ppr !== rawPpr) approximated.push('ppr');

  const rawTep = league.scoring_settings?.bonus_rec_te ?? 0;
  const tep = tepFromBonus(rawTep);
  if (rawTep > 0 && !(rawTep === 0.5 || rawTep === 1)) approximated.push('tep');

  return { format: { is_dynasty, num_qbs, num_teams, ppr, tep }, approximated };
}

/** Coerce arbitrary (possibly hand-edited) values into a supported combination. */
export function normalizeFormat(f: Partial<LeagueFormat> & Record<string, unknown>): LeagueFormat {
  const tep: TepLevel = f.tep === 'te+' || f.tep === 'te++' ? f.tep : 'none';
  return {
    is_dynasty: Boolean(f.is_dynasty),
    num_qbs: Number(f.num_qbs) >= 2 ? 2 : 1,
    num_teams: snapNearest(Number(f.num_teams) || 12, TEAM_OPTIONS),
    ppr: snapNearest(Number(f.ppr) || 0, PPR_OPTIONS),
    tep,
  };
}

/** Effective format = detected, with the user's manual overrides merged on top. */
export function applyOverride(
  detected: LeagueFormat,
  override?: Partial<LeagueFormat> | null,
): LeagueFormat {
  const merged: Record<string, unknown> = { ...detected };
  for (const [k, v] of Object.entries(override ?? {})) {
    if (v !== undefined && v !== null) merged[k] = v;
  }
  return normalizeFormat(merged as Partial<LeagueFormat> & Record<string, unknown>);
}

export function formatKey(f: LeagueFormat): string {
  return `d${f.is_dynasty ? 1 : 0}_q${f.num_qbs}_t${f.num_teams}_p${f.ppr}_${f.tep}`;
}

export function otherMode(f: LeagueFormat): LeagueFormat {
  return { ...f, is_dynasty: !f.is_dynasty };
}

/**
 * Query string for GET /values/current.
 * `tep` is only sent when it is not "none": the parameter is in our spec but I could not verify
 * live that FantasyCalc honors it (see README "Open items").
 */
export function fantasyCalcQuery(f: LeagueFormat): URLSearchParams {
  const q = new URLSearchParams({
    isDynasty: String(f.is_dynasty),
    numQbs: String(f.num_qbs),
    numTeams: String(f.num_teams),
    ppr: String(f.ppr),
  });
  if (f.tep !== 'none') q.set('tep', f.tep);
  return q;
}

/** Always-fetched set for the public explorer: 12-team 1QB full-PPR, redraft and dynasty. */
export const DEFAULT_FORMATS: LeagueFormat[] = [
  { is_dynasty: false, num_qbs: 1, num_teams: 12, ppr: 1, tep: 'none' },
  { is_dynasty: true, num_qbs: 1, num_teams: 12, ppr: 1, tep: 'none' },
];

export interface LeagueFormatRow {
  detected_format: Partial<LeagueFormat> & Record<string, unknown>;
  format_override?: (Partial<LeagueFormat> & Record<string, unknown>) | null;
}

/**
 * Which scoring_formats rows to refresh: every saved league's effective format plus its
 * Redraft/Dynasty twin (so the UI toggle has data), plus the public defaults.
 */
export function selectActiveFormats(
  leagues: LeagueFormatRow[],
  all: ScoringFormatRow[],
): ScoringFormatRow[] {
  const byKey = new Map(all.map((r) => [formatKey(r), r]));
  const wanted = new Map<number, ScoringFormatRow>();
  const add = (f: LeagueFormat) => {
    const row = byKey.get(formatKey(f));
    if (row) wanted.set(row.id, row);
  };
  for (const f of DEFAULT_FORMATS) add(f);
  for (const l of leagues) {
    const detected = normalizeFormat(l.detected_format);
    const effective = applyOverride(detected, l.format_override as Partial<LeagueFormat> | null);
    add(effective);
    add(otherMode(effective));
  }
  return [...wanted.values()].sort((a, b) => a.id - b.id);
}
