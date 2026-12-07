// FIND: rank a team's live work by fragility, with reasons, plus both bus factors.
//
//   F = I · min(1, max(0, 2 − K))
//
// One sole knower (K ≈ 1) keeps all of I; two equal knowers (K = 2) bring F to 0. Ties break on
// I, then K, then title, then id, so the same snapshot always gives the same list.
import {
  classicTruckFactor,
  criticalBusFactor,
  type BusUnit,
  type ClassicTruckFactor,
  type CriticalBusFactor,
} from './busfactor';
import { importanceOf, round, type Importance, type ImportanceFactor } from './importance';
import { findBroadcasters, knowledgeOf, type Knowledge } from './knowledge';
import { buildReasons, displayNames } from './reasons';
import { buildScope, type Unit } from './scope';
import { DEFAULT_SETTINGS, type EngineSettings } from './settings';
import type { Snapshot, SnapshotMeta } from './types';

export type FragilityLabel = 'high' | 'medium' | 'low';

export interface ItemScore {
  id: string;
  key: string | null;
  title: string;
  kind: Unit['kind'];
  rank: number;
  F: number;
  label: FragilityLabel;
  I: number;
  K: number;
  critical: boolean;
  knowers: { id: string; name: string; share: number }[];
  contributors: { id: string; name: string; share: number; commentOnly: boolean }[];
  factors: ImportanceFactor[];
  reasons: string[];
  reason: string;
}

export interface TeamReport {
  team: { id: string; name: string };
  referenceDate: string;
  settings: { tauDays: number; knowerShare: number; criticalDueDays: number; overloadCap: number };
  ranked: ItemScore[];
  /** R6, primary. */
  critical: CriticalBusFactor & { sentence: string };
  /** R7, secondary reference. */
  classic: ClassicTruckFactor;
  /** One sentence contrasting R6 and R7, or null when they agree. */
  contrast: string | null;
  broadcasters: { id: string; name: string }[];
  excludedEdges: number;
  meta: SnapshotMeta;
}

export const fragility = (I: number, K: number) => I * Math.min(1, Math.max(0, 2 - K));

export function labelOf(F: number, s: EngineSettings): FragilityLabel {
  if (F >= s.fragilityLabels.high) return 'high';
  if (F >= s.fragilityLabels.medium) return 'medium';
  return 'low';
}

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

export function analyzeTeam(
  snapshot: Snapshot,
  settings: EngineSettings = DEFAULT_SETTINGS,
): TeamReport {
  const referenceDate = snapshot.meta.referenceDate;
  const full = buildScope(snapshot);
  const scope = {
    ...full,
    units: full.units.filter((u) => u.kind !== 'workItem' || settings.rankStandaloneItems),
  };
  const broadcasters = findBroadcasters(scope, settings);
  const goalIds = new Set(snapshot.goals.map((g) => g.id));
  const goalNames = new Map(snapshot.goals.map((g) => [g.id, g.name]));
  const names = displayNames([...scope.pool.values()]);
  const nameOf = (id: string) => names.get(id) ?? id;

  const edgesByUnit = new Map<string, Snapshot['edges']>();
  for (const e of scope.edges) edgesByUnit.set(e.unitId, [...(edgesByUnit.get(e.unitId) ?? []), e]);

  // Pages inherit from what they document, which may belong to another team: score every unit
  // of the snapshot for importance, non-pages first.
  const allUnits = new Map(scope.allUnits.map((u) => [u.id, u]));
  const importance = new Map<string, Importance>();
  const ctx = {
    settings,
    referenceDate,
    goalName: (id: string) => goalNames.get(id) ?? id,
    unitTitle: (id: string) => allUnits.get(id)?.title ?? id,
    importanceOf: (id: string) => importance.get(id)?.I,
  };
  for (const u of allUnits.values())
    if (u.kind !== 'page') importance.set(u.id, importanceOf(u, ctx));
  for (const u of allUnits.values())
    if (u.kind === 'page') importance.set(u.id, importanceOf(u, ctx));

  const live = scope.units.filter((u) => u.live);
  const knowledge = new Map<string, Knowledge>(
    live.map((u) => [
      u.id,
      knowledgeOf(u.id, edgesByUnit.get(u.id) ?? [], {
        settings,
        referenceDate,
        broadcasters,
        goalIds,
      }),
    ]),
  );

  const scored = live.map((u) => {
    const k = knowledge.get(u.id) as Knowledge;
    const imp = importance.get(u.id) as Importance;
    const F = fragility(imp.I, k.K);
    const reasons = buildReasons(k, imp, { settings, referenceDate, nameOf, broadcasters });
    return {
      id: u.id,
      key: u.key,
      title: u.title,
      kind: u.kind,
      rank: 0,
      F: round(F),
      label: labelOf(F, settings),
      I: imp.I,
      K: round(k.K, 2),
      critical: imp.critical,
      knowers: k.contributions
        .filter((c) => k.knowerIds.includes(c.personId))
        .map((c) => ({ id: c.personId, name: nameOf(c.personId), share: round(c.share, 2) })),
      contributors: k.contributions.map((c) => ({
        id: c.personId,
        name: nameOf(c.personId),
        share: round(c.share, 2),
        commentOnly: c.commentOnly,
      })),
      factors: imp.factors,
      reasons: reasons.parts,
      reason: reasons.text,
    } satisfies ItemScore;
  });
  scored.sort(
    (a, b) =>
      b.F - a.F ||
      b.I - a.I ||
      a.K - b.K ||
      a.title.localeCompare(b.title) ||
      a.id.localeCompare(b.id),
  );
  scored.forEach((s, i) => (s.rank = i + 1));

  const members = scope.members.map((m) => ({ id: m.id, name: nameOf(m.id) }));
  const busUnits: BusUnit[] = live
    .filter((u) => u.kind !== 'workItem' || settings.busFactorStandaloneItems)
    .map((u) => {
      const imp = importance.get(u.id) as Importance;
      return {
        id: u.id,
        title: u.title,
        knowerIds: knowledge.get(u.id)?.knowerIds ?? [],
        critical: imp.critical,
        importance: imp.I,
        classicWeight: imp.classicWeight,
      };
    });
  const critical = criticalBusFactor(members, busUnits);
  const classic = classicTruckFactor(members, busUnits);
  const byId = new Map(scored.map((s) => [s.id, s]));
  return {
    team: { id: scope.team.id, name: scope.team.name },
    referenceDate,
    settings: {
      tauDays: settings.tauDays,
      knowerShare: settings.knowerShare,
      criticalDueDays: settings.criticalDueDays,
      overloadCap: settings.overloadCap,
    },
    ranked: scored,
    critical: { ...critical, sentence: criticalSentence(scope.team.name, critical, byId) },
    classic,
    contrast: contrastSentence(scope.team.name, critical, classic, byId),
    broadcasters: [...broadcasters].sort().map((id) => ({ id, name: nameOf(id) })),
    excludedEdges: scope.excludedEdges,
    meta: snapshot.meta,
  };
}

/** "billing retries, linked to goal …, due in 9 days": the stalled unit and why it matters. */
function describe(id: string, byId: Map<string, ItemScore>): string {
  const s = byId.get(id);
  if (!s) return id;
  const why = s.factors
    .filter((f) => (f.kind === 'goal' || f.kind === 'due') && f.text && f.contribution > 0)
    .map((f) => f.text);
  return `'${s.title}'${why.length ? ` (${why.join(', ')})` : ''}`;
}

function criticalSentence(
  team: string,
  r6: CriticalBusFactor,
  byId: Map<string, ItemScore>,
): string {
  if (r6.alreadyUncovered.length)
    return `${r6.alreadyUncovered.length} critical item(s) in ${team} already have no knower.`;
  if (r6.value === null)
    return `No group of up to ${people(r6.searchedUpTo)} in ${team} would leave a critical item without a knower.`;
  const top = r6.groups[0];
  if (!top) return '';
  const who = top.people.map((p) => p.name).join(' and ');
  const others = r6.groups.length - 1;
  return (
    `${r6.value === 1 ? 'One absence stalls' : `${r6.value} absences stall`} critical work: ` +
    `if ${who} ${top.people.length === 1 ? 'is' : 'are'} out, ${describe(top.stalls[0]?.id ?? '', byId)} has no one else who knows it` +
    (others ? ` (${others} other ${others === 1 ? 'group' : 'groups'} of the same size too)` : '') +
    '.'
  );
}

function contrastSentence(
  team: string,
  r6: CriticalBusFactor,
  r7: ClassicTruckFactor,
  byId: Map<string, ItemScore>,
): string | null {
  const top = r6.groups[0];
  if (r6.value === null || !top || r6.value >= r7.value) return null;
  const item = byId.get(top.stalls[0]?.id ?? '');
  const goal = item?.factors.some((f) => f.kind === 'goal' && f.contribution > 0);
  const due = item?.factors.find((f) => f.kind === 'due' && f.contribution > 0)?.text;
  const noun = item?.kind === 'page' ? 'page' : item?.kind === 'epic' ? 'epic' : 'work item';
  const what = `${goal ? 'a goal-linked' : noun === 'epic' ? 'an' : 'a'} ${noun}${due ? ` ${due}` : ''}`;
  return (
    `The classic truck factor says ${team} survives losing ${people(r7.value - 1)}. ` +
    `But ${r6.value === 1 ? 'one absence' : `${r6.value} absences`} stalls ${goal || due ? what : `'${item?.title ?? ''}'`}, ` +
    'and that is what decides whether a release slips.'
  );
}
