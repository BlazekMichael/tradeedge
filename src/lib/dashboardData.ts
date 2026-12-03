import type { Db } from './supabase/admin';

/**
 * FantasyCalc's own history, read through the signed-in user's client (snapshots and values are readable
 * reference data). Returns each given player's market value at the snapshot closest to `daysBack` ago,
 * or the oldest complete snapshot if history is shorter. Null when there is nothing older than the latest.
 */
export async function loadValueHistory(
  db: Db,
  formatId: number,
  ids: string[],
  now: Date,
  daysBack = 7,
): Promise<{ asOf: string; values: Map<string, number> } | null> {
  if (ids.length === 0) return null;
  const cutoff = new Date(now.getTime() - daysBack * 86_400_000).toISOString();

  const older = await db
    .from('fc_snapshots')
    .select('id,fetched_at')
    .eq('format_id', formatId)
    .eq('complete', true)
    .lte('fetched_at', cutoff)
    .order('fetched_at', { ascending: false })
    .limit(1);
  if (older.error) throw new Error(`fc_snapshots select: ${older.error.message}`);
  let snap = older.data?.[0] ?? null;

  if (!snap) {
    // Shorter history than a week: use the oldest snapshot, unless it is also the newest one.
    const [oldest, newest] = await Promise.all([
      db.from('fc_snapshots').select('id,fetched_at').eq('format_id', formatId).eq('complete', true).order('fetched_at', { ascending: true }).limit(1),
      db.from('fc_snapshots').select('id').eq('format_id', formatId).eq('complete', true).order('fetched_at', { ascending: false }).limit(1),
    ]);
    if (oldest.error) throw new Error(`fc_snapshots select: ${oldest.error.message}`);
    const o = oldest.data?.[0];
    if (!o || o.id === newest.data?.[0]?.id) return null;
    // Under two days of history is noise rather than news.
    if (now.getTime() - new Date(o.fetched_at).getTime() < 2 * 86_400_000) return null;
    snap = o;
  }

  const { data, error } = await db.from('fc_values').select('sleeper_id,value').eq('snapshot_id', snap.id).in('sleeper_id', ids);
  if (error) throw new Error(`fc_values select: ${error.message}`);
  return { asOf: snap.fetched_at as string, values: new Map((data ?? []).map((r: any) => [r.sleeper_id as string, Number(r.value)])) };
}
