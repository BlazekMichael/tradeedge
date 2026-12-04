import { describe, expect, it } from 'vitest';
import { achievements } from '../src/lib/achievements';

describe('achievements', () => {
  it('earns badges from counts and caps progress', () => {
    const none = achievements({ leagues: 0, saved: 0, proposed: 0, accepted: 0, block: 0 });
    expect(none.every((a) => !a.earned)).toBe(true);
    const some = achievements({ leagues: 4, saved: 12, proposed: 0, accepted: 1, block: 0 });
    const by = Object.fromEntries(some.map((a) => [a.id, a]));
    expect(by.kickoff.earned && by.multi.earned && by.playbook.earned && by.deep.earned && by.td.earned && by.call.earned).toBe(true);
    expect(by.hat.earned).toBe(false);
    expect(by.hat.have).toBe(1);
    expect(by.deep.have).toBe(10);
    expect(by.block.earned).toBe(false);
  });
});
