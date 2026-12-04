export interface SuggestPlayer {
  name: string;
  position: string;
  team: string | null;
}

/** Lowercase, drop accents and punctuation, so "Amon-Ra" and "amon ra" and "AMON-RA ST. BROWN" line up. */
export const norm = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Typeahead matches, best first: names that start with what was typed, then names where any word starts with it,
 * then names that contain it anywhere. Input order breaks ties, so pass the list with the most valuable players first.
 */
export function suggestPlayers(players: SuggestPlayer[], query: string, limit = 8): SuggestPlayer[] {
  const q = norm(query);
  if (q.length < 1) return [];
  const starts: SuggestPlayer[] = [];
  const words: SuggestPlayer[] = [];
  const inside: SuggestPlayer[] = [];
  for (const p of players) {
    const n = norm(p.name);
    if (n === q) continue; // already fully typed: nothing to suggest
    if (n.startsWith(q)) starts.push(p);
    else if (n.split(' ').some((w) => w.startsWith(q))) words.push(p);
    else if (q.length >= 2 && n.includes(q)) inside.push(p);
    if (starts.length >= limit) break;
  }
  return [...starts, ...words, ...inside].slice(0, limit);
}
