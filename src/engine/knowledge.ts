// Who knows each unit of work, and how concentrated that knowledge is.
//
//   w_p = Σ b(edge) · e^(−age/τ)          per person p, over p's edges on the unit
//   s_p = w_p / Σ_q w_q                    p's share of the unit's knowledge
//   K   = 1 / Σ_p s_p²                     effective number of knowers (inverse Simpson index)
//
// A knower has s ≥ knowerShare and at least one non-comment edge on the unit (comment-only
// people never count, R2). Broadcasters (R1) are people who comment on most of the scope's live
// work and do little else; their comment weight is dampened. Comments count at most
// `commentCap` per person per unit, so a long thread can't outweigh doing the work.
import type { Scope } from './scope';
import type { EngineSettings } from './settings';
import type { Edge, EdgeType } from './types';

export interface Contribution {
  personId: string;
  weight: number;
  share: number;
  /** Edge counts by type, after the comment cap. */
  edges: Partial<Record<EdgeType, number>>;
  commentOnly: boolean;
  dampened: boolean;
  /** Most recent activity (ISO date). */
  lastAt: string;
}

export interface Knowledge {
  unitId: string;
  total: number;
  /** Highest weight first; ties by person id. */
  contributions: Contribution[];
  /** Effective knowers; 0 when nobody has touched the unit. */
  K: number;
  knowerIds: string[];
}

const DAY_MS = 86_400_000;

export const ageDays = (at: string, reference: string): number =>
  Math.max(0, (Date.parse(reference) - Date.parse(at)) / DAY_MS);

export function baseWeight(e: Edge, settings: EngineSettings, isGoal: boolean): number {
  const w = settings.weights;
  switch (e.type) {
    case 'owns':
      return isGoal ? w.goalOwner : w.owner;
    case 'created':
      return w.creator;
    case 'assigned':
      return w.assignee;
    case 'edited':
      return w.contributor;
    case 'commented':
      return w.comment;
    case 'reported':
      return w.reporter;
  }
}

/** R1: people who comment on most live units in scope, and whose edges are mostly comments. */
export function findBroadcasters(scope: Scope, settings: EngineSettings): Set<string> {
  const live = new Set(scope.units.filter((u) => u.live).map((u) => u.id));
  if (!live.size) return new Set();
  const byPerson = new Map<string, { all: number; comments: number; units: Set<string> }>();
  for (const e of scope.edges) {
    if (!live.has(e.unitId)) continue;
    const s = byPerson.get(e.personId) ?? { all: 0, comments: 0, units: new Set<string>() };
    s.all += 1;
    if (e.type === 'commented') {
      s.comments += 1;
      s.units.add(e.unitId);
    }
    byPerson.set(e.personId, s);
  }
  const { minItemShare, minCommentShare } = settings.broadcaster;
  return new Set(
    [...byPerson]
      .filter(
        ([, s]) =>
          s.units.size / live.size >= minItemShare && s.comments / s.all >= minCommentShare,
      )
      .map(([id]) => id),
  );
}

export function knowledgeOf(
  unitId: string,
  edges: readonly Edge[],
  ctx: {
    settings: EngineSettings;
    referenceDate: string;
    broadcasters: Set<string>;
    goalIds?: Set<string>;
  },
): Knowledge {
  const { settings, referenceDate, broadcasters } = ctx;
  // Comment cap: keep each person's most recent comments on this unit.
  const kept: Edge[] = [];
  const comments = new Map<string, Edge[]>();
  for (const e of edges)
    if (e.type === 'commented') comments.set(e.personId, [...(comments.get(e.personId) ?? []), e]);
    else kept.push(e);
  for (const list of comments.values())
    kept.push(
      ...[...list]
        .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
        .slice(0, settings.commentCap),
    );

  const byPerson = new Map<string, Contribution>();
  for (const e of kept) {
    const c = byPerson.get(e.personId) ?? {
      personId: e.personId,
      weight: 0,
      share: 0,
      edges: {},
      commentOnly: true,
      dampened: false,
      lastAt: e.at,
    };
    let b = baseWeight(e, settings, ctx.goalIds?.has(e.targetId) ?? false);
    if (e.type === 'commented' && broadcasters.has(e.personId)) {
      b *= settings.broadcaster.dampening;
      c.dampened = true;
    }
    c.weight += b * Math.exp(-ageDays(e.at, referenceDate) / settings.tauDays);
    c.edges[e.type] = (c.edges[e.type] ?? 0) + 1;
    if (e.type !== 'commented') c.commentOnly = false;
    if (e.at > c.lastAt) c.lastAt = e.at;
    byPerson.set(e.personId, c);
  }
  const contributions = [...byPerson.values()];
  const total = contributions.reduce((n, c) => n + c.weight, 0);
  for (const c of contributions) c.share = total > 0 ? c.weight / total : 0;
  contributions.sort((a, b) => b.weight - a.weight || a.personId.localeCompare(b.personId));
  const sumSq = contributions.reduce((n, c) => n + c.share * c.share, 0);
  return {
    unitId,
    total,
    contributions,
    K: sumSq > 0 ? 1 / sumSq : 0,
    knowerIds: contributions
      .filter(
        (c) => c.share >= settings.knowerShare && !c.commentOnly && !broadcasters.has(c.personId),
      )
      .map((c) => c.personId),
  };
}
