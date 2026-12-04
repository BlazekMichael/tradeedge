import type { Db } from '../supabase/admin';
import type { Rookie } from './rookies';

/** Rookies (zero years of experience) at the four skill positions that have a market value in this format. */
export async function loadRookies(db: Db, formatId: number, rostered: Set<string>): Promise<Rookie[]> {
  const { data: ps, error } = await db
    .from('players')
    .select('sleeper_id,full_name,position,team')
    .eq('years_exp', 0)
    .in('position', ['QB', 'RB', 'WR', 'TE'])
    .limit(1500);
  if (error) throw new Error(`players select: ${error.message}`);
  const players = ps ?? [];
  const values = new Map<string, number>();
  const scores = new Map<string, { tag: string | null; gap: number | null }>();
  for (let i = 0; i < players.length; i += 150) {
    const ids = players.slice(i, i + 150).map((p) => p.sleeper_id as string);
    const [v, s] = await Promise.all([
      db.from('fc_values_latest').select('sleeper_id,value').eq('format_id', formatId).in('sleeper_id', ids),
      db.from('player_scores').select('sleeper_id,season,action_tag,value_gap').eq('format_id', formatId).in('sleeper_id', ids).order('season', { ascending: false }),
    ]);
    if (v.error) throw new Error(`fc_values_latest select: ${v.error.message}`);
    if (s.error) throw new Error(`player_scores select: ${s.error.message}`);
    for (const r of v.data ?? []) values.set(r.sleeper_id, Number(r.value));
    for (const r of s.data ?? []) if (!scores.has(r.sleeper_id)) scores.set(r.sleeper_id, { tag: r.action_tag ?? null, gap: r.value_gap == null ? null : Number(r.value_gap) });
  }
  return players
    .filter((p) => (values.get(p.sleeper_id) ?? 0) > 0)
    .map((p) => ({
      id: p.sleeper_id as string,
      name: p.full_name as string,
      position: p.position as string,
      team: (p.team as string | null) ?? null,
      value: values.get(p.sleeper_id)!,
      tag: scores.get(p.sleeper_id)?.tag ?? null,
      gap: scores.get(p.sleeper_id)?.gap ?? null,
      rostered: rostered.has(p.sleeper_id as string),
    }));
}
