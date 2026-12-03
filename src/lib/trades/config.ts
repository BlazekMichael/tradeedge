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
