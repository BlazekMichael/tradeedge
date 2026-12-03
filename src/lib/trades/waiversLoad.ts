import { loadScoredFormats, loadScores } from '../explorer/data';
import type { LoadedLeague } from './load';
import type { Asset } from './types';

const SKILL = new Set(['QB', 'RB', 'WR', 'TE']);

/**
 * Everyone with a score in this league's format who is not on any roster in the league.
 * Scores are public reference data (the same ones the explorer shows); only the roster list is private.
 */
export async function loadFreeAgents(loaded: LoadedLeague): Promise<Asset[]> {
  if (loaded.formatId == null) return [];
  const formats = await loadScoredFormats();
  const f = formats.find((x) => x.id === loaded.formatId);
  if (!f) return [];
  const rows = await loadScores(f.id, f.season);
  return rows
    .filter((r) => SKILL.has(r.position) && !loaded.rosteredIds.has(r.sleeper_id) && (r.fc_value ?? 0) > 0)
    .map((r): Asset => ({
      id: r.sleeper_id,
      name: r.name,
      position: r.position as Asset['position'],
      team: r.team,
      age: r.age,
      injury: r.injury,
      value: Math.round(r.fc_value ?? 0),
      tag: r.action_tag as Asset['tag'],
      gap: r.value_gap,
      prod_pct: r.prod_pct,
      value_pct: r.value_pct,
      games: r.games,
      flags: r.flags,
    }));
}
