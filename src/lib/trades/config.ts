/** Every tunable number in one place. */
export const TRADE_CONFIG = {
  /** Second and later pieces in a package are worth this fraction (consolidation: stars beat depth). */
  depthDiscount: 0.85,
  /** Largest market-value difference between the two sides, as a share of the larger side. */
  fairTolerance: 0.1,
  /** Partner must not come out worse than this by their own strategy (percent). */
  partnerMinUtilityPct: -0.25,
  /** A "value" trade needs at least this much production-vs-market edge (gap points). */
  minEdge: 15,
  /** A "value" trade may cost at most this much lineup/future value (percent): the edge is why you do it. */
  maxValueTradeLoss: -3,
  /** A "need" trade needs at least this much lineup/future improvement for you (percent). */
  minNeedUtilityPct: 3,
  maxGive: 2,
  maxGet: 2,
  poolGive: 6,
  poolGet: 8,
  /** Draft picks are added to the candidate pools on top of the player pools. */
  pickPoolGive: 3,
  pickPoolGet: 3,
  perPartner: 3,
  maxPerAsset: 2,
  maxSuggestions: 12,
  /** Players below this percentile of rostered-lineup value are not trade chips. */
  minTradeValuePctile: 0.25,
  /** Position strength z-score thresholds for needs. */
  needZ: -0.5,
  /** Strategy weights: [lineup now, future value]. */
  weights: {
    contender: [1.0, 0.2],
    fringe: [0.6, 0.4],
    rebuilder: [0.2, 1.0],
  } as Record<string, [number, number]>,
};

/** Settings for the "find a trade for this player" tool and the waiver ranking. */
export const FINDER_CONFIG = {
  /** Buying a specific target may cost a bit more lineup/future value than a normal idea. */
  maxTargetLossPct: -6,
  givePlayers: 10,
  givePicks: 4,
  /** Extra partner assets that may be added to the ask to even a deal out. */
  throwIns: 3,
  maxResults: 8,
  perGiveAsset: 3,
};

export const WAIVER_CONFIG = {
  /** Free agents that change the team by less than this (percent) are not worth a roster spot. */
  minUtilityPct: 0.15,
  /** Extra credit, in percentage points, for production the market underprices. */
  strongBuyBonus: 1.0,
  buyBonus: 0.5,
  needBonus: 0.3,
  /** Percentage points per 1.0 of context multiplier above or below 1 (a rising role is worth a bump). */
  contextWeight: 6,
  maxResults: 15,
};
