export interface OutlookTeam {
  rosterId: number;
  wins: number;
  losses: number;
  ties: number;
  /** Relative team strength; only ratios matter (lineup market value works well). */
  strength: number;
}

export type Pairing = [number, number];

export interface TeamOutlook {
  rosterId: number;
  playoffPct: number;
  expectedWins: number;
  /** 1 = hardest remaining schedule, N = easiest, ranked by average opponent strength. */
  scheduleRank: number;
  gamesLeft: number;
}

/** Deterministic pseudo-random numbers so the same league always shows the same odds. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Chance team A beats team B, from relative strength. Equal teams are a coin flip; a 20% edge is about 65%. */
export function winProb(a: number, b: number): number {
  const avg = Math.max((a + b) / 2, 1);
  return 1 / (1 + Math.exp(-(a - b) / (0.2 * avg)));
}

/**
 * Plays the rest of the regular season many times and counts how often each team lands in the playoff field.
 * `schedule` is the remaining weeks, each a list of head-to-head pairings. Ties in the standings are broken at
 * random, since points scored are not loaded here.
 */
export function simulateOutlook(teams: OutlookTeam[], schedule: Pairing[][], playoffTeams: number, sims = 2000, seed = 7): TeamOutlook[] {
  const rand = mulberry32(seed);
  const strength = new Map(teams.map((t) => [t.rosterId, t.strength]));
  const made = new Map(teams.map((t) => [t.rosterId, 0]));
  const wins = new Map(teams.map((t) => [t.rosterId, 0]));
  const cut = Math.min(Math.max(playoffTeams, 0), teams.length);

  for (let i = 0; i < sims; i++) {
    const w = new Map(teams.map((t) => [t.rosterId, t.wins + t.ties / 2]));
    for (const week of schedule) {
      for (const [a, b] of week) {
        if (!w.has(a) || !w.has(b)) continue;
        if (rand() < winProb(strength.get(a)!, strength.get(b)!)) w.set(a, w.get(a)! + 1);
        else w.set(b, w.get(b)! + 1);
      }
    }
    const order = teams.map((t) => ({ id: t.rosterId, w: w.get(t.rosterId)!, r: rand() })).sort((x, y) => y.w - x.w || y.r - x.r);
    order.forEach((o, idx) => {
      wins.set(o.id, wins.get(o.id)! + o.w);
      if (idx < cut) made.set(o.id, made.get(o.id)! + 1);
    });
  }

  const avgOpp = new Map<number, { sum: number; n: number }>();
  for (const week of schedule) {
    for (const [a, b] of week) {
      if (!strength.has(a) || !strength.has(b)) continue;
      const x = avgOpp.get(a) ?? { sum: 0, n: 0 };
      x.sum += strength.get(b)!; x.n++; avgOpp.set(a, x);
      const y = avgOpp.get(b) ?? { sum: 0, n: 0 };
      y.sum += strength.get(a)!; y.n++; avgOpp.set(b, y);
    }
  }
  const byHard = [...teams].sort((a, b) => {
    const A = avgOpp.get(a.rosterId); const B = avgOpp.get(b.rosterId);
    return (B ? B.sum / B.n : 0) - (A ? A.sum / A.n : 0) || a.rosterId - b.rosterId;
  });
  const rank = new Map(byHard.map((t, i) => [t.rosterId, i + 1]));

  return teams.map((t) => ({
    rosterId: t.rosterId,
    playoffPct: Math.round((1000 * made.get(t.rosterId)!) / sims) / 10,
    expectedWins: Math.round((10 * wins.get(t.rosterId)!) / sims) / 10,
    scheduleRank: rank.get(t.rosterId)!,
    gamesLeft: avgOpp.get(t.rosterId)?.n ?? 0,
  }));
}

/** Turns Sleeper matchup rows (two rosters share a matchup_id) into head-to-head pairings. */
export function pairingsFrom(rows: Array<{ roster_id: number; matchup_id: number | null }>): Pairing[] {
  const by = new Map<number, number[]>();
  for (const r of rows) if (r.matchup_id != null) by.set(r.matchup_id, [...(by.get(r.matchup_id) ?? []), r.roster_id]);
  return [...by.values()].filter((v) => v.length === 2).map((v) => [v[0], v[1]] as Pairing);
}
