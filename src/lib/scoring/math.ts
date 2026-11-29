export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

export function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Population standard deviation (we z-score against the whole pool, not a sample of it). */
export function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}

export const round = (x: number, dp: number): number => {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
};

/** First index in a sorted-ascending array whose value is >= x. */
function lowerBound(sorted: number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index whose value is > x. */
function upperBound(sorted: number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Percentile rank (0-100) of x against a pool sorted ascending: share of the pool below x, with
 * ties counting half. A value below the whole pool is 0, above it 100. Empty pool: 50 (no info).
 */
export function percentileRank(sortedAsc: number[], x: number): number {
  const n = sortedAsc.length;
  if (n === 0) return 50;
  const lt = lowerBound(sortedAsc, x);
  const le = upperBound(sortedAsc, x);
  return (100 * (lt + 0.5 * (le - lt))) / n;
}

/** Small-sample shrinkage: z * g / (g + k). Four games gets half credit, ten gets ~71%. */
export const shrink = (z: number, games: number, k = 4): number => (z * games) / (games + k);

/** Blend a recent-window metric with its season-long value; falls back to whichever exists. */
export function blend(recent: number | null, season: number | null, wRecent = 0.6): number | null {
  if (recent != null && season != null) return wRecent * recent + (1 - wRecent) * season;
  return recent ?? season;
}
