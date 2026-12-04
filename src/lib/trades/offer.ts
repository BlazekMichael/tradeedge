import type { Asset } from './types';

const names = (xs: Asset[]) => xs.map((a) => a.name).join(' + ');

/** One readable line for a suggested trade: "Send A + B to Team for C. They gain a bit of value (+3.2%)". */
export function offerLine(s: { partnerName: string; give: Asset[]; get: Asset[]; deltaPct: number }): string {
  const d = s.deltaPct;
  const tail = Math.abs(d) < 0.5 ? 'about even on market value' : d > 0 ? `you get +${d.toFixed(1)}% more market value` : `you give up ${Math.abs(d).toFixed(1)}% market value for fit`;
  return `Send ${names(s.give)} to ${s.partnerName} for ${names(s.get)}: ${tail}.`;
}
