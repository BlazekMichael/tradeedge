export interface ValuePoint { at: string; value: number }
export interface WeekRow { week: number; fp: number | null; xfp: number | null; targets: number | null; carries: number | null; snapPct: number | null }

/** One point per calendar day (the last snapshot that day), oldest first, thinned to at most `max` points. */
export function dailySeries(points: ValuePoint[], max = 120): ValuePoint[] {
  const byDay = new Map<string, ValuePoint>();
  for (const p of [...points].sort((a, b) => a.at.localeCompare(b.at))) byDay.set(p.at.slice(0, 10), p);
  const days = [...byDay.values()];
  if (days.length <= max) return days;
  const step = (days.length - 1) / (max - 1);
  const out: ValuePoint[] = [];
  for (let i = 0; i < max; i++) out.push(days[Math.round(i * step)]);
  return out;
}

export interface ValueSummary { latest: number; high: number; low: number; change: number | null; changePct: number | null; days: number }

/** Latest value, range, and the change since the point closest to `daysBack` days before the latest. */
export function summarizeValues(series: ValuePoint[], daysBack = 30): ValueSummary | null {
  if (series.length === 0) return null;
  const latest = series[series.length - 1];
  const vals = series.map((p) => p.value);
  const target = new Date(latest.at).getTime() - daysBack * 86_400_000;
  let base: ValuePoint | null = null;
  if (series.length > 1) {
    base = series[0];
    for (const p of series) if (Math.abs(new Date(p.at).getTime() - target) < Math.abs(new Date(base.at).getTime() - target)) base = p;
    if (base === latest) base = null;
  }
  const change = base ? latest.value - base.value : null;
  return {
    latest: latest.value,
    high: Math.max(...vals),
    low: Math.min(...vals),
    change,
    changePct: base && base.value > 0 ? Math.round((1000 * (latest.value - base.value)) / base.value) / 10 : null,
    days: series.length,
  };
}

/** Average over games with a number; null if none. */
export const avg = (xs: Array<number | null>): number | null => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/** Season line: games, fantasy points per game, expected per game, and the gap (positive = scoring above usage). */
export function weekSummary(rows: WeekRow[]) {
  const played = rows.filter((r) => r.fp != null);
  const fp = avg(played.map((r) => r.fp));
  const xfp = avg(played.map((r) => r.xfp));
  return { games: played.length, fp, xfp, over: fp != null && xfp != null ? fp - xfp : null };
}
