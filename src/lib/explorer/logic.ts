import type { LeagueFormat } from '../types';

export interface ExplorerRow {
  sleeper_id: string;
  name: string;
  position: string;
  team: string | null;
  age: number | null;
  injury: string | null;
  prod_pct: number;
  value_pct: number | null;
  value_gap: number | null;
  overperf_z: number | null;
  action_tag: string | null;
  quadrant: string | null;
  fc_value: number | null;
  fc_trend_30d: number | null;
  xfp_pg: number | null;
  fp_pg: number | null;
  games: number | null;
  flags: string[];
}

export type View = 'buy' | 'sell' | 'core' | 'fade' | 'all';
export const VIEWS: Array<{ id: View; label: string }> = [
  { id: 'buy', label: 'Buy low' },
  { id: 'sell', label: 'Sell high' },
  { id: 'core', label: 'Elite core' },
  { id: 'fade', label: 'Fade' },
  { id: 'all', label: 'All' },
];
const VIEW_TAGS: Record<View, string[] | null> = {
  buy: ['strong_buy', 'buy'],
  sell: ['strong_sell', 'sell'],
  core: ['elite_core'],
  fade: ['fade'],
  all: null,
};
export const POSITIONS = ['QB', 'RB', 'WR', 'TE'] as const;

export interface Query {
  view: View;
  pos: string | null;
  q: string;
  mine: boolean;
}

export function parseQuery(sp: Record<string, string | undefined>): Query {
  const view = VIEWS.some((v) => v.id === sp.view) ? (sp.view as View) : 'buy';
  const pos = POSITIONS.includes(sp.pos as any) ? (sp.pos as string) : null;
  return { view, pos, q: (sp.q ?? '').trim().slice(0, 60), mine: sp.mine === '1' };
}

const cmp = (a: number | null, b: number | null, dir: 1 | -1) =>
  dir * ((a ?? -Infinity) - (b ?? -Infinity)) || 0;

/** Rows for the table. Untagged players (no market value) are never listed: there is no gap to show. */
export function filterRows(rows: ExplorerRow[], query: Query, mineIds: Set<string> | null): ExplorerRow[] {
  const tags = VIEW_TAGS[query.view];
  const needle = query.q.toLowerCase();
  const out = rows.filter(
    (r) =>
      r.action_tag != null &&
      (tags == null || tags.includes(r.action_tag)) &&
      (query.pos == null || r.position === query.pos) &&
      (needle === '' || r.name.toLowerCase().includes(needle)) &&
      (!query.mine || (mineIds?.has(r.sleeper_id) ?? false)),
  );
  switch (query.view) {
    case 'sell':
      return out.sort((a, b) => (a.value_gap ?? 0) - (b.value_gap ?? 0) || cmp(b.fc_value, a.fc_value, 1)); // most negative gap first
    case 'core':
    case 'fade':
      return out.sort((a, b) => cmp(b.prod_pct, a.prod_pct, 1));
    case 'all':
      return out.sort((a, b) => cmp(b.fc_value, a.fc_value, 1));
    default:
      return out.sort((a, b) => cmp(b.value_gap, a.value_gap, 1) || cmp(b.fc_value, a.fc_value, 1));
  }
}

export function tagCounts(rows: ExplorerRow[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const r of rows) if (r.action_tag) c[r.action_tag] = (c[r.action_tag] ?? 0) + 1;
  return c;
}

export function formatLabel(f: LeagueFormat): string {
  const tep = f.tep === 'none' ? '' : ` · ${f.tep.toUpperCase()}`;
  const scoring = f.ppr === 1 ? 'PPR' : f.ppr === 0.5 ? 'Half PPR' : 'Standard';
  return `${f.is_dynasty ? 'Dynasty' : 'Redraft'} · ${f.num_qbs === 2 ? 'Superflex' : '1QB'} · ${f.num_teams}tm · ${scoring}${tep}`;
}

const r0 = (n: number) => Math.round(n);

export function ordinal(n: number): string {
  const v = Math.round(n);
  const t = v % 100;
  if (t >= 11 && t <= 13) return `${v}th`;
  return `${v}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[v % 10] ?? 'th'}`;
}
const sign = (n: number) => (n > 0 ? `+${r0(n)}` : `${r0(n)}`);

/**
 * Plain-English reasons behind a tag, built only from the stored score fields so the explanation
 * always agrees with the numbers in the table. gap = P - V - 8 * OP, so 8 * OP = P - V - gap.
 */
export function explain(r: ExplorerRow, dynasty: boolean): string[] {
  const out: string[] = [];
  const P = r.prod_pct;
  const V = r.value_pct;

  if (V == null || r.value_gap == null) {
    out.push('FantasyCalc has no market value for this player, so there is no buy or sell signal.');
    out.push(`Production alone ranks at the ${ordinal(P)} percentile for ${r.position}.`);
    return out;
  }

  out.push(
    `Production ranks at the ${ordinal(P)} percentile among relevant ${r.position}s; the market values him at the ${ordinal(V)}.`,
  );
  const adj = P - V - r.value_gap; // = 8 * OP
  if (Math.abs(adj) >= 2 && r.xfp_pg != null && r.fp_pg != null) {
    const d = r.fp_pg - r.xfp_pg;
    out.push(
      d > 0
        ? `He is scoring ${d.toFixed(1)} more points per game than his usage predicts (${r.fp_pg.toFixed(1)} vs ${r.xfp_pg.toFixed(1)} expected). That is hard to sustain, so the gap is reduced by ${r0(Math.abs(adj))}.`
        : `He is scoring ${Math.abs(d).toFixed(1)} fewer points per game than his usage predicts (${r.fp_pg.toFixed(1)} vs ${r.xfp_pg.toFixed(1)} expected). Results should rise toward his usage, so the gap is increased by ${r0(Math.abs(adj))}.`,
    );
  } else if (r.xfp_pg != null && r.fp_pg != null) {
    out.push(`Scoring is in line with usage (${r.fp_pg.toFixed(1)} actual vs ${r.xfp_pg.toFixed(1)} expected points per game), so no regression adjustment applies.`);
  }

  const gapText = `Gap ${sign(r.value_gap)} (production minus market, after that adjustment).`;
  switch (r.action_tag) {
    case 'strong_buy':
    case 'buy':
      out.push(`${gapText} Production is running well ahead of price: a buy-low candidate.`);
      break;
    case 'strong_sell':
    case 'sell':
      out.push(`${gapText} The market is paying for more than the production supports: a sell-high candidate.`);
      break;
    case 'elite_core':
      out.push(`${gapText} Elite production and elite value in step: a player to build around, not trade.`);
      break;
    case 'fade':
      out.push(`${gapText} Low production and low market value: not a trade target either way.`);
      break;
    default:
      out.push(`${gapText} Price and production roughly agree, or one of the safety floors applies.`);
  }

  if (dynasty && r.age != null) {
    out.push(`Dynasty format: the production percentile includes an age adjustment (age ${r0(r.age)}).`);
  }
  if (r.fc_trend_30d != null && Math.abs(r.fc_trend_30d) >= 100) {
    out.push(`Market value has ${r.fc_trend_30d > 0 ? 'risen' : 'fallen'} by ${Math.abs(r.fc_trend_30d)} points over the last 30 days.`);
  }
  if (r.flags.includes('low_sample')) out.push(`Only ${r.games ?? 'a few'} games played, so he is capped at Hold until the sample grows.`);
  if (r.flags.includes('low_usage')) out.push('Low snap or opportunity share: this tag is limited to Hold or Fade.');
  if (r.flags.includes('age_missing')) out.push('Age is unknown, so no dynasty age adjustment was applied.');
  if (r.injury) out.push(`Injury status: ${r.injury}.`);
  return out;
}
