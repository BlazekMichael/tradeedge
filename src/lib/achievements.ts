export interface Counts { leagues: number; saved: number; proposed: number; accepted: number; block: number }

export interface Achievement { id: string; title: string; text: string; need: number; have: number; earned: boolean }

const DEFS: Array<{ id: string; title: string; text: string; need: number; of: keyof Counts | 'made' }> = [
  { id: 'kickoff', title: 'Kickoff', text: 'Link your first league', need: 1, of: 'leagues' },
  { id: 'multi', title: 'Multi-league manager', text: 'Link three leagues', need: 3, of: 'leagues' },
  { id: 'playbook', title: 'Playbook started', text: 'Save your first trade idea', need: 1, of: 'saved' },
  { id: 'deep', title: 'Deep playbook', text: 'Save ten trade ideas', need: 10, of: 'saved' },
  { id: 'call', title: 'Made the call', text: 'Propose or complete a trade', need: 1, of: 'made' },
  { id: 'td', title: 'Touchdown', text: 'Get a trade accepted', need: 1, of: 'accepted' },
  { id: 'hat', title: 'Hat trick', text: 'Get three trades accepted', need: 3, of: 'accepted' },
  { id: 'block', title: 'Open for business', text: 'Put a player on the trade block', need: 1, of: 'block' },
];

/** Badges from simple counts of what you have done in the app. Nothing here is stored. */
export function achievements(c: Counts): Achievement[] {
  return DEFS.map((d) => {
    const have = d.of === 'made' ? c.proposed + c.accepted : c[d.of];
    return { id: d.id, title: d.title, text: d.text, need: d.need, have: Math.min(have, d.need), earned: have >= d.need };
  });
}
