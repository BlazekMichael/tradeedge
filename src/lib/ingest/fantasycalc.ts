import { fetchFantasyCalc, parseFantasyCalc } from '../sources/fantasycalc';
import { selectActiveFormats } from '../format';
import type { ScoringFormatRow } from '../types';
import type { Db } from '../supabase/admin';
import { insertChunks, logRun, selectAll, type JobResult } from './db';

/** The hard rule: at most one FantasyCalc request per parameter combination every 3 hours. */
export const FC_MIN_INTERVAL_MS = 3 * 60 * 60 * 1000;
/** After a failed request, wait this long before trying the same format again. */
export const FC_ERROR_BACKOFF_MS = 30 * 60 * 1000;
/** A response smaller than this is treated as broken rather than replacing good data. */
export const FC_MIN_ROWS = 50;

export function nextAllowedAt(lastFetchedAt: Date | null): Date | null {
  return lastFetchedAt ? new Date(lastFetchedAt.getTime() + FC_MIN_INTERVAL_MS) : null;
}

/** Pure guard so the rule is unit-testable. `force` never bypasses it. */
export function isRefreshAllowed(lastFetchedAt: Date | null, now: Date): boolean {
  const next = nextAllowedAt(lastFetchedAt);
  return !next || now.getTime() >= next.getTime();
}

export async function loadScoringFormats(db: Db): Promise<ScoringFormatRow[]> {
  const rows = await selectAll<any>(db, 'scoring_formats', 'id,is_dynasty,num_qbs,num_teams,ppr,tep', 'id');
  return rows.map((r) => ({ ...r, ppr: Number(r.ppr) }) as ScoringFormatRow);
}

export async function loadActiveFormats(db: Db): Promise<ScoringFormatRow[]> {
  const [all, leagues] = await Promise.all([
    loadScoringFormats(db),
    selectAll<any>(db, 'leagues', 'detected_format,format_override', 'id'),
  ]);
  return selectActiveFormats(leagues, all);
}

export type FormatOutcome =
  | { formatId: number; status: 'fetched'; rows: number; skippedRows: number; snapshotId: number }
  | { formatId: number; status: 'skipped'; reason: 'min_interval' | 'error_backoff'; retryAfter: string }
  | { formatId: number; status: 'error'; message: string };

async function latestSnapshotTime(db: Db, formatId: number): Promise<Date | null> {
  // counts incomplete snapshots too: a request was made, so the 3h clock is running
  const { data, error } = await db
    .from('fc_snapshots')
    .select('fetched_at')
    .eq('format_id', formatId)
    .order('fetched_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(`fc_snapshots select: ${error.message}`);
  return data && data[0] ? new Date(data[0].fetched_at as string) : null;
}

async function recentErrorAt(db: Db, formatId: number, now: Date): Promise<Date | null> {
  const since = new Date(now.getTime() - FC_ERROR_BACKOFF_MS).toISOString();
  const { data, error } = await db
    .from('sync_runs')
    .select('started_at')
    .eq('source', 'fantasycalc')
    .eq('status', 'error')
    .eq('detail->>format_id', String(formatId))
    .gte('started_at', since)
    .order('started_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(`sync_runs select: ${error.message}`);
  return data && data[0] ? new Date(data[0].started_at as string) : null;
}

export async function ingestFantasyCalcFormat(
  db: Db,
  fmt: ScoringFormatRow,
  now = new Date(),
): Promise<FormatOutcome> {
  const last = await latestSnapshotTime(db, fmt.id);
  if (!isRefreshAllowed(last, now)) {
    return {
      formatId: fmt.id,
      status: 'skipped',
      reason: 'min_interval',
      retryAfter: nextAllowedAt(last)!.toISOString(),
    };
  }
  const errAt = await recentErrorAt(db, fmt.id, now);
  if (errAt) {
    return {
      formatId: fmt.id,
      status: 'skipped',
      reason: 'error_backoff',
      retryAfter: new Date(errAt.getTime() + FC_ERROR_BACKOFF_MS).toISOString(),
    };
  }

  try {
    const json = await fetchFantasyCalc(fmt);
    const { rows, skipped } = parseFantasyCalc(json);
    if (rows.length < FC_MIN_ROWS) {
      throw new Error(`FantasyCalc returned only ${rows.length} usable rows; refusing to publish`);
    }

    // The DB trigger is the backstop for the 3h rule if two workers race past the check above.
    const { data: snap, error: snapErr } = await db
      .from('fc_snapshots')
      .insert({ format_id: fmt.id, complete: false })
      .select('id')
      .single();
    if (snapErr) throw new Error(`fc_snapshots insert: ${snapErr.message}`);
    const snapshotId = snap!.id as number;

    // Deliberately NOT deleting the snapshot on failure from here on: the upstream request already
    // happened, so the 3h window stays closed. The previous complete snapshot keeps serving.
    await insertChunks(
      db,
      'fc_values',
      rows.map((r) => ({ ...r, snapshot_id: snapshotId })),
    );
    const { error: doneErr } = await db
      .from('fc_snapshots')
      .update({ complete: true, row_count: rows.length })
      .eq('id', snapshotId);
    if (doneErr) throw new Error(`fc_snapshots update: ${doneErr.message}`);

    return { formatId: fmt.id, status: 'fetched', rows: rows.length, skippedRows: skipped, snapshotId };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await logRun(db, 'fantasycalc', 'error', { format_id: fmt.id, message });
    return { formatId: fmt.id, status: 'error', message };
  }
}

/** Refresh every active format (or just one). Formats run sequentially, politely spaced. */
export async function ingestFantasyCalc(
  db: Db,
  opts: { formatId?: number; delayMs?: number } = {},
): Promise<JobResult> {
  const formats = opts.formatId
    ? (await loadScoringFormats(db)).filter((f) => f.id === opts.formatId)
    : await loadActiveFormats(db);
  if (formats.length === 0) throw new Error('No matching scoring formats');

  const outcomes: FormatOutcome[] = [];
  for (const f of formats) {
    outcomes.push(await ingestFantasyCalcFormat(db, f));
    if (opts.delayMs !== 0) await new Promise((r) => setTimeout(r, opts.delayMs ?? 400));
  }
  const fetched = outcomes.filter((o) => o.status === 'fetched').length;
  const errors = outcomes.filter((o) => o.status === 'error');
  const detail = { formats: formats.length, fetched, errors: errors.length, outcomes };
  if (errors.length === formats.length) throw new Error(`All FantasyCalc fetches failed: ${errors[0] && (errors[0] as any).message}`);
  return { status: fetched === 0 ? 'skipped' : 'success', detail };
}
