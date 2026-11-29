import type { Db } from '../supabase/admin';
import { withRun, type JobResult, type SyncSource } from './db';
import { ingestFantasyCalc } from './fantasycalc';
import { ingestIdMap } from './idmap';
import { ingestScores } from './scores';
import { ingestSleeperPlayers } from './sleeperPlayers';
import { ingestStats } from './stats';

export type JobName = 'sleeper-players' | 'nflverse' | 'fantasycalc' | 'scores';
/** Bootstrap order: players first (id map needs them), stats next (needs the id map), then values, scores last (they read everything above). */
export const ALL_JOBS: JobName[] = ['sleeper-players', 'nflverse', 'fantasycalc', 'scores'];

export interface JobOpts {
  /** Bypass the app-level freshness guards. NEVER bypasses the FantasyCalc 3-hour rule. */
  force?: boolean;
  season?: number;
  formatId?: number;
}

export interface StepOutcome {
  step: string;
  ok: boolean;
  status?: JobResult['status'];
  detail?: Record<string, unknown>;
  error?: string;
}

async function step(
  db: Db,
  name: string,
  source: SyncSource,
  fn: () => Promise<JobResult>,
): Promise<StepOutcome> {
  try {
    const r = await withRun(db, source, fn);
    return { step: name, ok: true, status: r.status, detail: r.detail };
  } catch (e) {
    return { step: name, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Runs one job. Never throws: failures come back as steps with ok=false (already logged to sync_runs). */
export async function runJob(db: Db, job: JobName, opts: JobOpts = {}): Promise<StepOutcome[]> {
  switch (job) {
    case 'sleeper-players':
      return [
        await step(db, 'sleeper_players', 'sleeper_players', () => ingestSleeperPlayers(db, { force: opts.force })),
        await step(db, 'ff_playerids', 'ff_playerids', () => ingestIdMap(db)),
      ];
    case 'nflverse':
      return [
        await step(db, 'nflverse_stats', 'nflverse_stats', () =>
          ingestStats(db, { force: opts.force, season: opts.season }),
        ),
      ];
    case 'fantasycalc':
      return [await step(db, 'fantasycalc', 'fantasycalc', () => ingestFantasyCalc(db, { formatId: opts.formatId }))];
    case 'scores':
      return [await step(db, 'scores', 'scores', () => ingestScores(db, { season: opts.season, formatId: opts.formatId }))];
  }
}

/** Run a data job, then recompute scores so they never lag the data they are built from. */
export async function runJobThenScores(db: Db, job: JobName, opts: JobOpts = {}): Promise<StepOutcome[]> {
  const steps = await runJob(db, job, opts);
  if (job === 'scores' || !steps.some((s) => s.ok)) return steps;
  return [...steps, ...(await runJob(db, 'scores', { season: opts.season }))];
}

export async function runJobs(db: Db, jobs: JobName[], opts: JobOpts = {}): Promise<StepOutcome[]> {
  const out: StepOutcome[] = [];
  for (const j of jobs) out.push(...(await runJob(db, j, opts)));
  return out;
}
