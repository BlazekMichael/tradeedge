import { describe, expect, it } from 'vitest';
import { avg, dailySeries, summarizeValues, weekSummary } from '../src/lib/players/series';

const pt = (d: string, value: number) => ({ at: `${d}T12:00:00Z`, value });

describe('player series', () => {
  it('keeps the last snapshot per day, oldest first', () => {
    const s = dailySeries([pt('2026-01-02', 5), { at: '2026-01-01T01:00:00Z', value: 1 }, { at: '2026-01-01T20:00:00Z', value: 2 }]);
    expect(s.map((p) => p.value)).toEqual([2, 5]);
  });
  it('thins long series but keeps both ends', () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ at: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString(), value: i }));
    const s = dailySeries(many, 50);
    expect(s).toHaveLength(50);
    expect(s[0].value).toBe(0);
    expect(s[49].value).toBe(299);
  });
  it('summarizes change over about 30 days', () => {
    const s = [pt('2026-01-01', 1000), pt('2026-01-15', 1100), pt('2026-01-31', 1200)];
    expect(summarizeValues(s)).toMatchObject({ latest: 1200, high: 1200, low: 1000, change: 200, changePct: 20 });
    expect(summarizeValues([pt('2026-01-01', 900)])).toMatchObject({ change: null, changePct: null });
    expect(summarizeValues([])).toBeNull();
  });
  it('summarizes weekly production against expectation', () => {
    expect(avg([null, 4, 6])).toBe(5);
    expect(avg([null])).toBeNull();
    const w = weekSummary([
      { week: 1, fp: 20, xfp: 15, targets: 8, carries: 0, snapPct: 0.9 },
      { week: 2, fp: null, xfp: null, targets: null, carries: null, snapPct: null },
      { week: 3, fp: 10, xfp: 15, targets: 5, carries: 0, snapPct: 0.8 },
    ]);
    expect(w.games).toBe(2);
    expect(w.fp).toBe(15);
    expect(w.over).toBe(0);
  });
});
