import { describe, expect, it } from 'vitest';
import { offerLine } from '../src/lib/trades/offer';

const a = (name: string) => ({ name }) as any;
describe('offerLine', () => {
  it('names both sides and describes the value gap', () => {
    expect(offerLine({ partnerName: 'Mudcats', give: [a('A'), a('B')], get: [a('C')], deltaPct: 3.24 })).toBe('Send A + B to Mudcats for C: you get +3.2% more market value.');
    expect(offerLine({ partnerName: 'X', give: [a('A')], get: [a('C')], deltaPct: 0.2 })).toContain('about even');
    expect(offerLine({ partnerName: 'X', give: [a('A')], get: [a('C')], deltaPct: -4 })).toContain('give up 4.0%');
  });
});
