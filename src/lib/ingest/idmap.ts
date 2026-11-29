import { parseCsv, str, type Row } from '../csv';
import { fetchPlayerIdsCsv } from '../sources/nflverse';
import type { Db } from '../supabase/admin';
import { selectAll, type JobResult } from './db';

const GSIS = /^00-\d{7}$/;

export interface IdPair {
  sleeper_id: string;
  gsis_id: string;
  pfr_id: string | null;
}

/** Valid, de-duplicated (both directions) sleeper<->gsis pairs from the ff_playerids CSV. */
export function parseIdPairs(rows: Row[]): IdPair[] {
  const seenSleeper = new Set<string>();
  const seenGsis = new Set<string>();
  const out: IdPair[] = [];
  for (const r of rows) {
    const sleeper = str(r.sleeper_id);
    const gsis = str(r.gsis_id);
    if (!sleeper || !gsis || !GSIS.test(gsis) || !/^\d+$/.test(sleeper)) continue;
    if (seenSleeper.has(sleeper) || seenGsis.has(gsis)) continue;
    seenSleeper.add(sleeper);
    seenGsis.add(gsis);
    out.push({ sleeper_id: sleeper, gsis_id: gsis, pfr_id: str(r.pfr_id) });
  }
  return out;
}

/** Map nflverse ids (gsis, pfr) onto the Sleeper players already in Postgres. */
export async function ingestIdMap(db: Db): Promise<JobResult> {
  const text = await fetchPlayerIdsCsv();
  const pairs = parseIdPairs(parseCsv(text!));

  const existing = new Set(
    (await selectAll<{ sleeper_id: string }>(db, 'players', 'sleeper_id', 'sleeper_id')).map((p) => p.sleeper_id),
  );
  if (existing.size === 0) throw new Error('players table is empty; run the Sleeper players sync first');
  const applicable = pairs.filter((p) => existing.has(p.sleeper_id));

  let updated = 0;
  for (let i = 0; i < applicable.length; i += 2000) {
    const { data, error } = await db.rpc('apply_player_idmap', { rows: applicable.slice(i, i + 2000) });
    if (error) throw new Error(`apply_player_idmap: ${error.message}`);
    updated += Number(data ?? 0);
  }

  // Coverage: active skill players that still have no gsis_id will have no nflverse stats.
  const { count, error: covErr } = await db
    .from('players')
    .select('sleeper_id', { count: 'exact', head: true })
    .in('position', ['QB', 'RB', 'WR', 'TE'])
    .eq('status', 'Active')
    .is('gsis_id', null);
  if (covErr) throw new Error(`coverage query: ${covErr.message}`);

  return {
    status: 'success',
    detail: { pairs_in_file: pairs.length, applicable: applicable.length, updated, active_skill_without_gsis: count },
  };
}
