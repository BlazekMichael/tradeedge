import type { PlayerWeekRow } from '../types';

export interface ContextRow {
  season: number;
  gsis_id: string;
  position: string;
  team: string | null;
  as_of_week: number;
  games: number;
  last_week: number;
  xfp_recent: number | null;
  xfp_season: number | null;
  snap_recent: number | null;
  snap_season: number | null;
  role_trend: number | null;
  trend_label: 'rising' | 'steady' | 'falling';
}

export const TREND_CONFIG = {
  /** Games counted as "recent", and how fast older ones fade (weight halves every `halfLife` games). */
  window: 4,
  halfLife: 2,
  /** Each signal's change is capped so one freak game cannot swing the whole read. */
  cap: 0.6,
  /** Expected points matter more than snap share; both together describe the role. */
  xfpWeight: 0.55,
  snapWeight: 0.45,
  /** Few games means little evidence: the trend is scaled by n / (n + shrinkGames). */
  shrinkGames: 3,
  /** Labels flip at this size of change. */
  threshold: 0.15,
  /** Floors so a bench player's tiny baseline does not make every change look huge. */
  xfpFloor: 3,
  snapFloor: 0.15,
};

const played = (r: PlayerWeekRow) => (r.offense_snaps ?? 1) > 0 && ((r.snap_pct ?? 1) > 0 || r.targets + r.carries + r.attempts > 0 || r.fantasy_points_ppr != null);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round = (x: number | null, d: number) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

/** Mean of the values that exist; null if none. */
function mean(xs: Array<number | null>): number | null {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Weighted mean where the newest game counts most. `xs` is oldest first; missing values are skipped. */
export function recencyMean(xs: Array<number | null>, halfLife = TREND_CONFIG.halfLife): number | null {
  let num = 0;
  let den = 0;
  xs.forEach((x, i) => {
    if (x == null) return;
    const w = 0.5 ** ((xs.length - 1 - i) / halfLife);
    num += w * x;
    den += w;
  });
  return den > 0 ? num / den : null;
}

/**
 * How a player's role has moved lately compared with his season: expected points and snap share over the last
 * few games (newest weighted most) against the full-season average. Positive = growing role. A player who goes
 * from 23% of snaps to 83% reads strongly rising; one whose carries and snaps slip reads falling.
 */
export function buildContext(weekRows: PlayerWeekRow[]): ContextRow[] {
  if (weekRows.length === 0) return [];
  const C = TREND_CONFIG;
  const asOf = Math.max(...weekRows.map((r) => r.week));
  const season = weekRows[0].season;
  const by = new Map<string, PlayerWeekRow[]>();
  for (const r of weekRows) by.set(r.gsis_id, [...(by.get(r.gsis_id) ?? []), r]);

  const out: ContextRow[] = [];
  for (const [gsis, rows] of by) {
    const games = rows.filter(played).sort((a, b) => a.week - b.week);
    if (games.length === 0) continue;
    const last = games[games.length - 1];
    const recent = games.slice(-C.window);
    const pts = (r: PlayerWeekRow) => r.total_fantasy_points_exp ?? r.fantasy_points_ppr;
    const xr = recencyMean(recent.map(pts));
    const xs = mean(games.map(pts));
    const sr = recencyMean(recent.map((r) => r.snap_pct));
    const ss = mean(games.map((r) => r.snap_pct));

    const xT = xr != null && xs != null ? clamp((xr - xs) / Math.max(xs, C.xfpFloor), -C.cap, C.cap) : null;
    const sT = sr != null && ss != null ? clamp((sr - ss) / Math.max(ss, C.snapFloor), -C.cap, C.cap) : null;
    let trend: number | null = null;
    if (xT != null && sT != null) trend = C.xfpWeight * xT + C.snapWeight * sT;
    else trend = xT ?? sT;
    if (trend != null) trend *= games.length / (games.length + C.shrinkGames);

    out.push({
      season,
      gsis_id: gsis,
      position: last.position,
      team: last.team,
      as_of_week: asOf,
      games: games.length,
      last_week: last.week,
      xfp_recent: round(xr, 2),
      xfp_season: round(xs, 2),
      snap_recent: round(sr, 4),
      snap_season: round(ss, 4),
      role_trend: round(trend, 3),
      trend_label: trend == null ? 'steady' : trend >= C.threshold ? 'rising' : trend <= -C.threshold ? 'falling' : 'steady',
    });
  }
  return out;
}
