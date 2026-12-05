import type { Db } from '../supabase/admin';
import { isPlayer, type Asset } from '../trades/types';
import { loadContexts, type ContextPlayer } from './load';

/**
 * Adds role-trend, schedule and injury context to each player asset in place. Never throws: if the context tables
 * are missing (migration not run yet) or empty, assets stay without context and everything behaves as before.
 */
export async function attachContext(db: Db, assets: Asset[], dynasty: boolean, gsisById?: Map<string, string | null>): Promise<boolean> {
  try {
    const players = assets.filter(isPlayer);
    if (players.length === 0) return false;
    let gsis = gsisById;
    if (!gsis) {
      gsis = new Map();
      const ids = players.map((a) => a.id);
      for (let i = 0; i < ids.length; i += 150) {
        const { data, error } = await db.from('players').select('sleeper_id,gsis_id').in('sleeper_id', ids.slice(i, i + 150));
        if (error) return false;
        for (const r of data ?? []) gsis.set(r.sleeper_id, r.gsis_id ?? null);
      }
    }
    const input: ContextPlayer[] = players.map((a) => ({ sleeper_id: a.id, gsis_id: gsis!.get(a.id) ?? null, position: a.position, team: a.team, injury: a.injury }));
    const ctx = await loadContexts(db, input, dynasty);
    for (const a of players) a.context = ctx.get(a.id) ?? null;
    return true;
  } catch {
    return false;
  }
}
