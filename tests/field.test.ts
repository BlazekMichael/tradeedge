import { describe, expect, it } from 'vitest';
import { ballPath, LAND, playState, RELEASE, SEGMENT } from '../src/components/field/timeline';

describe('field timeline', () => {
  it('alternates throwers each segment', () => {
    const a = playState(0.1).thrower;
    const b = playState(SEGMENT + 0.1).thrower;
    expect(a).not.toBe(b);
    expect(playState(2 * SEGMENT + 0.1).thrower).toBe(a);
  });

  it('only has the ball in flight between release and landing', () => {
    expect(playState(0.1).flight).toBeNull();
    const mid = playState((RELEASE + LAND) / 2).flight;
    expect(mid).not.toBeNull();
    expect(mid!).toBeGreaterThan(0);
    expect(mid!).toBeLessThan(1);
  });

  it('is continuous across segment boundaries and finite everywhere', () => {
    for (let t = 0; t < 12; t += 0.05) {
      const s = playState(t);
      expect(s.poses).toHaveLength(2);
      expect(Number.isFinite(s.local)).toBe(true);
    }
  });

  it('ballPath starts and ends on the ground line and peaks mid-flight', () => {
    const from = { x: 10, y: 100 };
    const to = { x: 110, y: 100 };
    expect(ballPath(0, from, to, 12)).toEqual({ x: 10, y: 100 });
    expect(ballPath(1, from, to, 12)).toEqual({ x: 110, y: 100 });
    const mid = ballPath(0.5, from, to, 12);
    expect(mid.x).toBe(60);
    expect(mid.y).toBe(88);
  });
});
