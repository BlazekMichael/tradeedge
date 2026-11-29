import Papa from 'papaparse';

export type Row = Record<string, string>;

export function parseCsv(text: string): Row[] {
  const res = Papa.parse<Row>(text, { header: true, skipEmptyLines: true });
  if (res.data.length === 0) throw new Error('CSV parsed to zero rows');
  return res.data;
}

const NULLISH = new Set(['', 'NA', 'NaN', 'Inf', '-Inf', 'null', 'NULL']);

/** Number or null. nflverse writes missing values as "NA". */
export function num(v: string | undefined | null): number | null {
  if (v == null) return null;
  const s = v.trim();
  if (NULLISH.has(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function str(v: string | undefined | null): string | null {
  if (v == null) return null;
  const s = v.trim();
  return NULLISH.has(s) ? null : s;
}

export const round = (v: number | null, dp: number): number | null =>
  v == null ? null : Math.round(v * 10 ** dp) / 10 ** dp;
