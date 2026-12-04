export interface BoardRow { name: string; record: string }

/** "8-3" or "8-3-1"; a dash when the league has not played yet or records are missing. */
export function recordText(w: number | null, l: number | null, t: number | null): string {
  if (w == null || l == null) return '—';
  return `${w}-${l}${t ? `-${t}` : ''}`;
}

/** Split rows into pages of `size` for the board to flip through. */
export function pages<T>(rows: T[], size = 2): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/** Board names are short: clip long league names so they fit one line. */
export function clip(s: string, max = 22): string {
  const t = s.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}
