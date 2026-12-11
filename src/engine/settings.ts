// Every tunable number of the engine, with its default and a one-line reason. The method is
// documented in docs/evaluation.md; changing a default must keep `npm run eval` green.

export interface EngineSettings {
  /** Recency decay: an edge's weight is multiplied by e^(−age/τ). */
  tauDays: number;
  /** Base weight per edge kind. */
  weights: {
    owner: number;
    creator: number;
    assignee: number;
    goalOwner: number;
    contributor: number;
    reporter: number;
    /** Consent edges (D10): a pledged backup, and one who finished the learn-by-doing plan. */
    pledged: number;
    trained: number;
  };
  broadcaster: {
    /** Commented on at least this share of the live items in scope… */
    minItemShare: number;
    /** …and at least this share of their edges in scope are comments. */
    minCommentShare: number;
  };
  /** A person with a share s ≥ this is a knower (shares come from non-comment edges only). */
  knowerShare: number;
  /** "Critical" (R6): live and goal-linked, or due within this many days (or overdue). */
  criticalDueDays: number;
  /** Importance weights; they sum to 1 so I ∈ [0, 1]. */
  importance: { goal: number; due: number; priority: number; scope: number; blocking: number };
  /** Open children at which the scope factor saturates. */
  scopeChildren: number;
  /** A page inherits this share of the importance of the item it documents. */
  documentsInheritance: number;
  /** Rank work items that have no epic as their own units: a lone task can be fragile work. */
  rankStandaloneItems: boolean;
  /**
   * Count standalone items in R6/R7. Off: the bus factors are defined on epics (children folded
   * in) and pages, as in docs/northwind.md. On, Northwind's six small tasks of Ali's move
   * Payments' R7 from 3 to 2.
   */
  busFactorStandaloneItems: boolean;
  /** F at or above these is labelled high / medium. */
  fragilityLabels: { high: number; medium: number };
  /** R7 item weight, as docs/northwind.md defines the classic truck factor. */
  classicWeights: { base: number; goalLinked: number; dueSoon: number };
  /** R3: open assigned items at or above this exclude a person as an understudy (Step 3). */
  overloadCap: number;
  /**
   * PICK's closeness (D10). `ppr`: Personalized PageRank from the unit with this restart
   * probability. `coactivity`: only the number of other units a candidate shares with the
   * covered knowers (no walk, no links). The app always uses ppr; coactivity exists for the
   * ablation study (docs/engineering-report.md).
   */
  pick: { restart: number; proximity: 'ppr' | 'coactivity' };
}

export const DEFAULT_SETTINGS: EngineSettings = {
  tauDays: 45,
  weights: {
    owner: 1.0,
    creator: 0.9,
    assignee: 0.8,
    goalOwner: 0.7,
    contributor: 0.6,
    reporter: 0.2,
    pledged: 0.5,
    trained: 1.0,
  },
  broadcaster: { minItemShare: 0.5, minCommentShare: 0.8 },
  knowerShare: 0.2,
  criticalDueDays: 14,
  importance: { goal: 0.35, due: 0.3, priority: 0.1, scope: 0.15, blocking: 0.1 },
  scopeChildren: 5,
  documentsInheritance: 0.9,
  rankStandaloneItems: true,
  busFactorStandaloneItems: false,
  fragilityLabels: { high: 0.25, medium: 0.06 },
  classicWeights: { base: 1, goalLinked: 1, dueSoon: 1 },
  overloadCap: 15,
  pick: { restart: 0.15, proximity: 'ppr' },
};

/** Stored settings are partial; anything missing or invalid falls back to the default. */
export function withDefaults(partial: { overloadCap?: unknown } = {}): EngineSettings {
  const cap = partial.overloadCap;
  return {
    ...DEFAULT_SETTINGS,
    overloadCap:
      typeof cap === 'number' && Number.isInteger(cap) && cap >= 1 && cap <= 100
        ? cap
        : DEFAULT_SETTINGS.overloadCap,
  };
}
