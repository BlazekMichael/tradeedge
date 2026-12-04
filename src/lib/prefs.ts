import { DEFAULT_JERSEY, JERSEYS } from '@/components/field/jerseys';

export interface Prefs {
  sound: boolean;
  jersey: string;
}

/** Sound starts off: an app that beeps unasked is a bad surprise at work. */
export const DEFAULT_PREFS: Prefs = { sound: false, jersey: DEFAULT_JERSEY };

export const PREFS_KEY = 'tradeedge:prefs';

/** Reads whatever is stored and keeps only what is valid. */
export function parsePrefs(raw: string | null | undefined): Prefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const v = JSON.parse(raw);
    return {
      sound: v?.sound === true,
      jersey: typeof v?.jersey === 'string' && JERSEYS.some((j) => j.id === v.jersey) ? v.jersey : DEFAULT_JERSEY,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}
