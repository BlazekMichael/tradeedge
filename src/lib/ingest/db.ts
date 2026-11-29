import type { Db } from '../supabase/admin';

export type SyncSource =
  | 'fantasycalc'
  | 'sleeper_players'
  | 'nflverse_stats'
  | 'ffopportunity'
  | 'ff_playerids'
  | 'scores';

export interface JobResult {
  status: 'success' | 'skipped';
  detail: Record<string, unknown>;
}

function fail(what: string, error: { message: string } | null): asserts error is null {
  if (error) throw new Error(`${what}: ${error.message}`);
}

export async function upsertChunks(
  db: Db,
  table: string,
  rows: object[],
  onConflict: string,
  size = 1000,
): Promise<void> {
  for (let i = 0; i < rows.length; i += size) {
    const { error } = await db.from(table).upsert(rows.slice(i, i + size), { onConflict });
    fail(`${table} upsert`, error);
  }
}

export async function insertChunks(db: Db, table: string, rows: object[], size = 1000): Promise<void> {
  for (let i = 0; i < rows.length; i += size) {
    const { error } = await db.from(table).insert(rows.slice(i, i + size));
    fail(`${table} insert`, error);
  }
}

/**
 * PostgREST caps responses (1000 rows by default), so page through everything.
 * `order` must be a unique key (or end in one): paging without a stable order can skip or repeat rows.
 */
export async function selectAll<T>(
  db: Db,
  table: string,
  columns: string,
  order: string | string[],
  apply?: (q: any) => any,
): Promise<T[]> {
  const orderCols = Array.isArray(order) ? order : [order];
  const out: T[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    let q = db.from(table).select(columns);
    if (apply) q = apply(q);
    for (const c of orderCols) q = q.order(c, { ascending: true });
    q = q.range(from, from + page - 1);
    const { data, error } = await q;
    fail(`${table} select`, error);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < page) break;
  }
  return out;
}

export async function lastSuccessAt(db: Db, source: SyncSource): Promise<Date | null> {
  const { data, error } = await db
    .from('sync_runs')
    .select('started_at')
    .eq('source', source)
    .eq('status', 'success')
    .order('started_at', { ascending: false })
    .limit(1);
  fail('sync_runs select', error);
  return data && data[0] ? new Date(data[0].started_at as string) : null;
}

/** Record a run. Used for the whole job (withRun) and for one-off facts (a skipped format). */
export async function logRun(
  db: Db,
  source: SyncSource,
  status: 'running' | 'success' | 'skipped' | 'error',
  detail: Record<string, unknown> = {},
): Promise<number> {
  const { data, error } = await db
    .from('sync_runs')
    .insert({
      source,
      status,
      detail,
      finished_at: status === 'running' ? null : new Date().toISOString(),
    })
    .select('id')
    .single();
  fail('sync_runs insert', error);
  return data!.id as number;
}

async function finishRun(db: Db, id: number, status: 'success' | 'skipped' | 'error', detail: object) {
  const { error } = await db
    .from('sync_runs')
    .update({ status, detail, finished_at: new Date().toISOString() })
    .eq('id', id);
  fail('sync_runs update', error);
}

/** Wrap a job: log running -> success/skipped/error, rethrow errors after recording them. */
export async function withRun(
  db: Db,
  source: SyncSource,
  fn: () => Promise<JobResult>,
): Promise<JobResult> {
  const id = await logRun(db, source, 'running');
  try {
    const res = await fn();
    await finishRun(db, id, res.status, res.detail);
    return res;
  } catch (e) {
    await finishRun(db, id, 'error', { message: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
