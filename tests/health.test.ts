import { describe, expect, it } from 'vitest';
import { evaluateSource, summarize, HEALTH_RULES } from '../src/lib/health';

const now = new Date('2026-12-03T12:00:00Z');
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const rule = { source: 'fantasycalc', label: 'FC', maxAgeHours: 12 };

describe('evaluateSource', () => {
  it('is ok when a recent run succeeded', () => {
    const c = evaluateSource(rule, [{ status: 'success', started_at: hoursAgo(3) }], now);
    expect(c.state).toBe('ok');
    expect(c.ageHours).toBe(3);
  });
  it('treats a deliberate skip as healthy', () => {
    expect(evaluateSource(rule, [{ status: 'skipped', started_at: hoursAgo(2) }], now).state).toBe('ok');
  });
  it('warns when the latest run failed but earlier data is still fresh', () => {
    const c = evaluateSource(rule, [{ status: 'error', started_at: hoursAgo(1) }, { status: 'success', started_at: hoursAgo(5) }], now);
    expect(c.state).toBe('warn');
  });
  it('is stale when the last good run is too old, and says so when failing', () => {
    const c = evaluateSource(rule, [{ status: 'error', started_at: hoursAgo(1) }, { status: 'success', started_at: hoursAgo(30) }], now);
    expect(c.state).toBe('stale');
    expect(c.reason).toMatch(/failed/);
  });
  it('is stale when it has never completed', () => {
    expect(evaluateSource(rule, [], now).state).toBe('stale');
    expect(evaluateSource(rule, [{ status: 'error', started_at: hoursAgo(1) }], now).state).toBe('stale');
  });
  it('warns about a run stuck in "running"', () => {
    const c = evaluateSource(rule, [{ status: 'running', started_at: hoursAgo(1) }, { status: 'success', started_at: hoursAgo(4) }], now);
    expect(c.state).toBe('warn');
    expect(evaluateSource(rule, [{ status: 'running', started_at: new Date(now.getTime() - 60_000).toISOString() }, { status: 'success', started_at: hoursAgo(4) }], now).state).toBe('ok');
  });
});

describe('summarize', () => {
  it('rolls the worst check up to the overall status', () => {
    const ok = evaluateSource(rule, [{ status: 'success', started_at: hoursAgo(1) }], now);
    const warn = evaluateSource(rule, [{ status: 'error', started_at: hoursAgo(1) }, { status: 'success', started_at: hoursAgo(2) }], now);
    const stale = evaluateSource(rule, [], now);
    expect(summarize([ok], now).status).toBe('ok');
    expect(summarize([ok, warn], now).status).toBe('degraded');
    expect(summarize([ok, warn, stale], now).status).toBe('down');
  });
  it('watches every source the cron jobs log', () => {
    expect(HEALTH_RULES.map((r) => r.source).sort()).toEqual(['fantasycalc', 'ff_playerids', 'nflverse_stats', 'scores', 'sleeper_players']);
  });
});
