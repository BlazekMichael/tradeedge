export type TrendLabel = 'rising' | 'steady' | 'falling';

/** What the app knows about a player beyond market value: role trend, injury, schedule. Multipliers are around 1.0. */
export interface AssetContext {
  /** Rest-of-season desirability relative to market value (see CONTEXT_CONFIG for limits). */
  mult: number;
  /** This week's lineup multiplier: availability, matchup and role together. */
  weekMult: number;
  trend: TrendLabel | null;
  roleTrend: number | null;
  xfpRecent: number | null;
  xfpSeason: number | null;
  snapRecent: number | null;
  snapSeason: number | null;
  /** This week's opponent and how soft (above 1) or tough (below 1) it is for the player's position. */
  opp: string | null;
  oppRatio: number | null;
  /** Average softness of the next few opponents, and how many were counted. */
  sos: number | null;
  sosGames: number;
  notes: string[];
}

export const CONTEXT_CONFIG = {
  /** How strongly a rising or falling role moves desirability (max role_trend is about 0.6). */
  trendWeight: { redraft: 0.5, dynasty: 0.3 },
  /** How strongly the next opponents' softness moves it. */
  sosWeight: { redraft: 0.5, dynasty: 0.15 },
  sosCap: 0.25,
  sosGames: 4,
  /** Share of normal value kept by injury designation, for a season race and for a long-term hold. */
  injury: {
    out: { redraft: 0.55, dynasty: 0.92 },
    doubtful: { redraft: 0.8, dynasty: 0.97 },
    questionable: { redraft: 0.95, dynasty: 0.99 },
    other: { redraft: 0.95, dynasty: 0.99 },
  },
  /** Not listed hurt but absent for this many of the latest weeks. */
  missedGap: 3,
  missed: { redraft: 0.9, dynasty: 0.98 },
  clamp: [0.5, 1.3] as const,
  matchupWeight: 0.6,
  matchupCap: 0.3,
  /** Notes only appear when the effect is big enough to matter. */
  noteTrend: 0.15,
  noteSos: 0.07,
};

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const OUTISH = new Set(['out', 'ir', 'pup', 'sus', 'suspended', 'na', 'cov', 'dnr', 'inactive']);
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Injury designations as a keep-factor on value. Out-type statuses cost the most. */
export function injuryFactor(injury: string | null, dynasty: boolean): { factor: number; severity: 'none' | 'out' | 'doubtful' | 'questionable' | 'other' } {
  const s = (injury ?? '').trim().toLowerCase();
  const k = dynasty ? 'dynasty' : 'redraft';
  if (!s) return { factor: 1, severity: 'none' };
  if (OUTISH.has(s)) return { factor: CONTEXT_CONFIG.injury.out[k], severity: 'out' };
  if (s === 'doubtful') return { factor: CONTEXT_CONFIG.injury.doubtful[k], severity: 'doubtful' };
  if (s === 'questionable') return { factor: CONTEXT_CONFIG.injury.questionable[k], severity: 'questionable' };
  return { factor: CONTEXT_CONFIG.injury.other[k], severity: 'other' };
}

/** Availability for this week's lineup only: Out cannot start, Doubtful rarely does. */
export function weekAvailability(injury: string | null): number {
  const s = (injury ?? '').trim().toLowerCase();
  if (!s) return 1;
  if (OUTISH.has(s)) return 0;
  if (s === 'doubtful') return 0.25;
  if (s === 'questionable') return 0.9;
  return 0.95;
}

export interface ContextInput {
  position: string;
  injury: string | null;
  dynasty: boolean;
  trend: {
    label: TrendLabel;
    roleTrend: number | null;
    xfpRecent: number | null;
    xfpSeason: number | null;
    snapRecent: number | null;
    snapSeason: number | null;
    lastWeek: number;
    asOfWeek: number;
  } | null;
  /** Opponent softness ratios for the next games, soonest first. */
  upcoming: Array<{ opp: string; ratio: number }>;
}

/** Combines role trend, injury, absence and schedule into multipliers and plain-language notes. */
export function adjustContext(i: ContextInput): AssetContext {
  const C = CONTEXT_CONFIG;
  const mode = i.dynasty ? 'dynasty' : 'redraft';
  const notes: string[] = [];
  const t = i.trend;

  const roleTrend = t?.roleTrend ?? null;
  const trendMult = roleTrend == null ? 1 : 1 + clamp(roleTrend, -0.5, 0.5) * C.trendWeight[mode];
  if (t && roleTrend != null && Math.abs(roleTrend) >= C.noteTrend) {
    const snaps = t.snapRecent != null && t.snapSeason != null ? `${pct(t.snapRecent)} of snaps lately vs ${pct(t.snapSeason)} on the season` : null;
    const pts = t.xfpRecent != null && t.xfpSeason != null ? `expected points ${t.xfpRecent.toFixed(1)} vs ${t.xfpSeason.toFixed(1)} per game` : null;
    const detail = [snaps, pts].filter(Boolean).join(', ');
    notes.push(`${roleTrend > 0 ? 'Role growing' : 'Role shrinking'}${detail ? `: ${detail}` : ''}.`);
  }

  const near = i.upcoming.slice(0, C.sosGames);
  const sos = near.length ? near.reduce((s, x) => s + x.ratio, 0) / near.length : null;
  const sosMult = sos == null ? 1 : 1 + clamp(sos - 1, -C.sosCap, C.sosCap) * C.sosWeight[mode];
  if (sos != null && Math.abs(sos - 1) >= C.noteSos) {
    const d = Math.round(Math.abs(sos - 1) * 100);
    notes.push(`${sos < 1 ? 'Tough' : 'Soft'} schedule: the next ${near.length} opponent${near.length === 1 ? '' : 's'} allow about ${d}% ${sos < 1 ? 'fewer' : 'more'} ${i.position} points than average.`);
  }

  const inj = injuryFactor(i.injury, i.dynasty);
  if (inj.severity !== 'none') {
    notes.push(inj.severity === 'out' ? `Listed ${i.injury}: expect missed games.` : `Listed ${i.injury}.`);
  }
  let missed = 1;
  if (t && inj.severity === 'none' && t.asOfWeek - t.lastWeek >= C.missedGap) {
    missed = C.missed[mode];
    notes.push(`Has not played since week ${t.lastWeek}.`);
  }

  const mult = clamp(trendMult * sosMult * inj.factor * missed, C.clamp[0], C.clamp[1]);

  const weekAvail = weekAvailability(i.injury);
  const next = i.upcoming[0] ?? null;
  const matchup = next ? 1 + clamp(next.ratio - 1, -C.matchupCap, C.matchupCap) * C.matchupWeight : 1;
  const weekTrend = roleTrend == null ? 1 : 1 + clamp(roleTrend, -0.5, 0.5) * 0.5;
  const weekMult = weekAvail * matchup * weekTrend;

  return {
    mult: Math.round(mult * 1000) / 1000,
    weekMult: Math.round(weekMult * 1000) / 1000,
    trend: t?.label ?? null,
    roleTrend,
    xfpRecent: t?.xfpRecent ?? null,
    xfpSeason: t?.xfpSeason ?? null,
    snapRecent: t?.snapRecent ?? null,
    snapSeason: t?.snapSeason ?? null,
    opp: next?.opp ?? null,
    oppRatio: next?.ratio ?? null,
    sos: sos == null ? null : Math.round(sos * 1000) / 1000,
    sosGames: near.length,
    notes,
  };
}

/** Market value with context applied. Used for "how much do I want him" math, never for deal fairness. */
export const withContext = (value: number, c: AssetContext | null | undefined): number => value * (c?.mult ?? 1);
