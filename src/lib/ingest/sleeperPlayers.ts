import { getAllPlayers, type SleeperPlayer } from '../sources/sleeper';
import type { Db } from '../supabase/admin';
import { lastSuccessAt, upsertChunks, type JobResult } from './db';

/** Positions kept: skill players for scoring, K/DEF so every id on a Sleeper roster resolves. */
const KEEP = new Set(['QB', 'RB', 'WR', 'TE', 'K', 'DEF']);
export const SLEEPER_PLAYERS_MIN_INTERVAL_MS = 20 * 60 * 60 * 1000; // Sleeper asks: at most daily

export function toPlayerRows(all: Record<string, SleeperPlayer>, now = new Date()) {
  const rows: object[] = [];
  for (const [id, p] of Object.entries(all)) {
    if (!p.position || !KEEP.has(p.position)) continue;
    const name =
      p.full_name?.trim() || [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || null;
    if (!name) continue;
    rows.push({
      sleeper_id: String(p.player_id ?? id),
      full_name: name,
      position: p.position,
      team: p.team ?? null,
      age: typeof p.age === 'number' ? p.age : null,
      birth_date: p.birth_date && /^\d{4}-\d{2}-\d{2}$/.test(p.birth_date) ? p.birth_date : null,
      years_exp: typeof p.years_exp === 'number' ? p.years_exp : null,
      status: p.status ?? null,
      injury_status: p.injury_status ?? null,
      search_rank: typeof p.search_rank === 'number' ? Math.round(p.search_rank) : null,
      raw: {
        active: p.active ?? null,
        number: p.number ?? null,
        college: p.college ?? null,
        depth_chart_order: p.depth_chart_order ?? null,
        depth_chart_position: p.depth_chart_position ?? null,
        fantasy_positions: p.fantasy_positions ?? null,
      },
      updated_at: now.toISOString(),
    });
  }
  return rows;
}

/**
 * Cache Sleeper's player universe. gsis_id / pfr_id are intentionally NOT written here (the
 * upsert leaves omitted columns untouched); ingestIdMap owns them so the UNIQUE gsis_id
 * constraint is managed in one place.
 */
export async function ingestSleeperPlayers(db: Db, opts: { force?: boolean } = {}): Promise<JobResult> {
  if (!opts.force) {
    const last = await lastSuccessAt(db, 'sleeper_players');
    if (last && Date.now() - last.getTime() < SLEEPER_PLAYERS_MIN_INTERVAL_MS) {
      return { status: 'skipped', detail: { reason: 'fetched within the last 20h', last: last.toISOString() } };
    }
  }
  const all = await getAllPlayers();
  const rows = toPlayerRows(all);
  if (rows.length < 1000) throw new Error(`Sleeper returned only ${rows.length} players; refusing to publish`);
  await upsertChunks(db, 'players', rows, 'sleeper_id', 1000);
  return { status: 'success', detail: { fetched: Object.keys(all).length, stored: rows.length } };
}
