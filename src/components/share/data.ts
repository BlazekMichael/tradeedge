import type { Asset } from '@/lib/trades/types';
import type { CardData, CardRow } from './card';

export function rowOf(a: Asset): CardRow {
  const meta =
    a.position === 'PICK'
      ? 'Draft pick'
      : [a.position, a.team ?? 'FA', a.age != null ? `${Math.round(a.age)}y` : null].filter(Boolean).join(' · ');
  return { name: a.name, meta, value: a.value };
}

export function toCardData(s: { partnerName: string; give: Asset[]; get: Asset[]; deltaPct: number; kind: 'value' | 'need' | 'target' | 'offer' | 'saved' }): CardData {
  return {
    partner: s.partnerName,
    give: s.give.map(rowOf),
    get: s.get.map(rowOf),
    deltaPct: s.deltaPct,
    kind: s.kind === 'value' ? 'Buy low / sell high' : s.kind === 'target' ? 'Target' : s.kind === 'offer' ? 'Offer' : s.kind === 'saved' ? 'Saved idea' : 'Fills a need',
  };
}
