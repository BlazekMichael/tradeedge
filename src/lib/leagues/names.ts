/** Sleeper stores a team name nobody set as an empty string, so "?? fallback" never reaches the fallback. */
export const cleanName = (s: string | null | undefined): string | null => {
  const t = (s ?? '').trim();
  return t === '' ? null : t;
};

export interface NamedRoster {
  team_name?: string | null;
  owner_name?: string | null;
  owner_sleeper_id?: string | null;
  sleeper_roster_id: number;
}

/**
 * What to call a team: the team name if one was set, else the manager's Sleeper name, else a numbered placeholder.
 * A roster with no manager at all is labelled as open so it is clear why it has no name.
 */
export function teamLabel(r: NamedRoster): string {
  const name = cleanName(r.team_name) ?? cleanName(r.owner_name);
  if (name) return name;
  return r.owner_sleeper_id ? `Team ${r.sleeper_roster_id}` : `Open team ${r.sleeper_roster_id}`;
}
