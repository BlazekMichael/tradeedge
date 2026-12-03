import type { Db } from './supabase/admin';

export interface HealthRule {
  source: string;
  label: string;
  /** The newest successful (or deliberately skipped) run may be at most this old. */
  maxAgeHours: number;
}

/** Generous on purpose: the goal is "something is silently broken", not "a job ran 5 minutes late". */
export const HEALTH_RULES: HealthRule[] = [
  { source: 'fantasycalc', label: 'Player values (FantasyCalc)', maxAgeHours: 12 },
  { source: 'scores', label: 'Buy/sell scores', maxAgeHours: 12 },
  { source: 'sleeper_players', label: 'Player directory (Sleeper)', maxAgeHours: 72 },
  { source: 'ff_playerids', label: 'ID crosswalk', maxAgeHours: 72 },
  { source: 'nflverse_stats', label: 'Game stats (nflverse)', maxAgeHours: 9 * 24 },
];

/** A run still marked "running" after this long is treated as dead. */
export const STUCK_RUN_MINUTES = 30;

export interface RunRow {
  status: 'running' | 'success' | 'skipped' | 'error';
  started_at: string;
}

export type CheckState = 'ok' | 'warn' | 'stale';

export interface Check {
  source: string;
  label: string;
  state: CheckState;
  /** Why the state is not ok, in plain words. */
  reason: string | null;
  lastOkAt: string | null;
  ageHours: number | null;
  maxAgeHours: number;
}

export type Overall = 'ok' | 'degraded' | 'down';

export interface HealthReport {
  status: Overall;
  checkedAt: string;
  checks: Check[];
}

const HOUR = 3_600_000;

/**
 * Pure: one source's recent runs (newest first) to a verdict.
 * stale = no good run inside the window; warn = the latest run failed but an earlier one is still fresh.
 */
export function evaluateSource(rule: HealthRule, runs: RunRow[], now: Date): Check {
  const ok = runs.find((r) => r.status === 'success' || r.status === 'skipped');
  const lastOkAt = ok ? ok.started_at : null;
  const ageHours = lastOkAt ? (now.getTime() - new Date(lastOkAt).getTime()) / HOUR : null;
  const latest = runs[0];

  const base = { source: rule.source, label: rule.label, lastOkAt, maxAgeHours: rule.maxAgeHours };
  const rounded = ageHours == null ? null : Math.round(ageHours * 10) / 10;

  if (ageHours == null) return { ...base, state: 'stale', reason: 'Has never completed.', ageHours: null };
  if (ageHours > rule.maxAgeHours) {
    const failing = latest && latest.status === 'error';
    return {
      ...base,
      state: 'stale',
      reason: failing ? 'Out of date and the latest run failed.' : 'Out of date: it has not run recently.',
      ageHours: rounded,
    };
  }
  if (latest && latest.status === 'error') {
    return { ...base, state: 'warn', reason: 'The latest run failed; the previous data is still fresh.', ageHours: rounded };
  }
  if (latest && latest.status === 'running') {
    const mins = (now.getTime() - new Date(latest.started_at).getTime()) / 60_000;
    if (mins > STUCK_RUN_MINUTES) {
      return { ...base, state: 'warn', reason: 'A run started a while ago and never finished.', ageHours: rounded };
    }
  }
  return { ...base, state: 'ok', reason: null, ageHours: rounded };
}

export function summarize(checks: Check[], now: Date): HealthReport {
  const status: Overall = checks.some((c) => c.state === 'stale') ? 'down' : checks.some((c) => c.state === 'warn') ? 'degraded' : 'ok';
  return { status, checkedAt: now.toISOString(), checks };
}

/** Reads the most recent runs per source with the service-role client. */
export async function loadHealth(db: Db, now = new Date()): Promise<HealthReport> {
  const checks = await Promise.all(
    HEALTH_RULES.map(async (rule) => {
      const { data, error } = await db
        .from('sync_runs')
        .select('status,started_at')
        .eq('source', rule.source)
        .order('started_at', { ascending: false })
        .limit(20);
      if (error) throw new Error(`sync_runs select: ${error.message}`);
      return evaluateSource(rule, (data ?? []) as RunRow[], now);
    }),
  );
  return summarize(checks, now);
}
