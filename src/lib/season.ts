/**
 * NFL season for a calendar date: the season runs Sep -> Feb, so Jan/Feb still belong to
 * the previous year's season. From March the new season's data starts to exist.
 * (Prefer Sleeper's /state/nfl `season` when reachable; this is the fallback.)
 */
export function seasonFromDate(d: Date): number {
  return d.getUTCMonth() >= 2 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}
