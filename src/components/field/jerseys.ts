export interface Team {
  jersey: string;
  jerseyDark: string;
  helmet: string;
  pants: string;
}

/** Multiplies each colour channel, e.g. 0.7 for a darker shade of the same colour. */
export function shade(hex: string, factor: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

const team = (color: string, pants = '#fff1e8'): Team => ({ jersey: color, jerseyDark: shade(color, 0.7), helmet: color, pants });

export interface JerseyPreset {
  id: string;
  label: string;
  teams: [Team, Team];
}

export const JERSEYS: JerseyPreset[] = [
  { id: 'classic', label: 'Classic', teams: [team('#ff004d'), team('#29adff')] },
  { id: 'gridiron', label: 'Gold & Purple', teams: [team('#ffc400'), team('#7e4fd1')] },
  { id: 'pine', label: 'Green & Orange', teams: [team('#1fa35c'), team('#ff8a1f')] },
  { id: 'night', label: 'Black & Silver', teams: [team('#3b3b4f', '#c2c3c7'), team('#c2c3c7', '#3b3b4f')] },
  { id: 'retro', label: 'Maroon & Teal', teams: [team('#a8325e'), team('#1ba5a5')] },
];

export const DEFAULT_JERSEY = JERSEYS[0].id;

export const jerseyById = (id: string | null | undefined): JerseyPreset => JERSEYS.find((j) => j.id === id) ?? JERSEYS[0];

/** The next preset after this one, wrapping around. */
export const nextJersey = (id: string): string => JERSEYS[(JERSEYS.findIndex((j) => j.id === id) + 1) % JERSEYS.length].id;
