// FIND: rank a team's live work by fragility, with reasons, plus both bus factors.
//
//   F = I · min(1, max(0, 2 − K))
//
// One sole knower (K ≈ 1) keeps all of I; two equal knowers (K = 2) bring F to 0. Ties break on
// I, then K, then title, then id, so the same snapshot always gives the same list.
//
// A page that documents a ranked item is not a row of its own: it is attached to that item
// (`docs`), and the row ranks by the riskier of the two. A design doc and its epic are one piece
// of work; ranking the doc above the epic it explains would mislead. Pages that document nothing
// live in this team's list keep their own rows.
import {
  classicTruckFactor,
  criticalBusFactor,
  type BusUnit,
  type ClassicTruckFactor,
  type CriticalBusFactor,
} from './busfactor';
import { importanceOf, round, type Importance, type ImportanceFactor } from './importance';
import { findBroadcasters, knowledgeOf, type Knowledge } from './knowledge';
import { buildReasons, displayNames, list } from './reasons';
import { readinessOf, type Readiness } from './readiness';
import { people } from './wording';
import { buildScope, type Unit } from './scope';
import { DEFAULT_SETTINGS, type EngineSettings } from './settings';
import type { UnderstudyPick } from './pick';
import type { Snapshot, SnapshotMeta } from './types';

export type FragilityLabel = 'high' | 'medium' | 'low';

export interface ItemScore {
  id: string;
  key: string | null;
  title: string;
  kind: Unit['kind'];
  rank: number;
  /** The row's fragility: the higher of its own and its attached docs'. */
  F: number;
  /** The item's own fragility, before its docs. */
  ownF: number;
  label: FragilityLabel;
  I: number;
  K: number;
  critical: boolean;
  knowers: { id: string; name: string; share: number }[];
  contributors: { id: string; name: string; share: number; commentOnly: boolean }[];
  factors: ImportanceFactor[];
  reasons: string[];
  reason: string;
  /** Pages that document this item, scored on their own (rank = this row's rank). */
  docs: ItemScore[];
  /** PICK for fragile rows (high or medium), added when the scan finishes (D10). */
  pick?: UnderstudyPick;
  /** The previous scan's numbers, when they differ: "fragility before → after". */
  before?: { F: number; K: number; scoredOn: string };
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
  /** What this data can support (absent on reports stored before Step 5). */
  readiness?: Readiness;
}

/** Every scored unit, rows and their attached docs, in rank order. */
export const allScores = (r: Pick<TeamReport, 'ranked'>): ItemScore[] =>
  r.ranked.flatMap((s) => [s, ...s.docs]);

export const fragility = (I: number, K: number) => I * Math.min(1, Math.max(0, 2 - K));

export function labelOf(F: number, s: EngineSettings): FragilityLabel {
  if (F >= s.fragilityLabels.high) return 'high';
  if (F >= s.fragilityLabels.medium) return 'medium';
  return 'low';
}

export { classicLine } from './wording';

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
      ownF: round(F),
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
      docs: [],
    } satisfies ItemScore as ItemScore;
  });
  const rows = attachDocs(scored, scope.units, settings);
  rows.sort(
    (a, b) =>
      b.F - a.F ||
      b.I - a.I ||
      a.K - b.K ||
      a.title.localeCompare(b.title) ||
      a.id.localeCompare(b.id),
  );
  rows.forEach((s, i) => {
    s.rank = i + 1;
    for (const d of s.docs) d.rank = i + 1;
  });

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
    ranked: rows,
    critical: { ...critical, sentence: criticalSentence(scope.team.name, critical, byId) },
    classic,
    contrast: contrastSentence(scope.team.name, critical, classic, byId),
    broadcasters: [...broadcasters].sort().map((id) => ({ id, name: nameOf(id) })),
    excludedEdges: scope.excludedEdges,
    meta: snapshot.meta,
    readiness: readinessOf(snapshot, scope, allScores({ ranked: rows }).length),
  };
}

/** Folds each page that documents a ranked item into that item's row (the most important one). */
/**
 * Engine text as it is shown, whatever version wrote it: scans stored before 9 Dec carry "(R3)",
 * "(R2)" and "F 0.02 vs 0.00" in their reasons. Applied when rendering, not only when scoring.
 */
export function plainEngineText(text: string): string {
  return text
    .replace(
      / \(the doc is the riskier part: F [\d.]+ vs [\d.]+ for the item\)/g,
      ' (the doc is the riskier part)',
    )
    .replace(/\s*\((?:Personalized )?PageRank\)/g, '')
    .replace(/\s*\(R\d+(?:,\s*R\d+)*\)/g, '');
}

const plainPick = (p: UnderstudyPick): UnderstudyPick => ({
  ...p,
  noSafeBackup: p.noSafeBackup === null ? null : plainEngineText(p.noSafeBackup),
  plan: p.plan.map(plainEngineText),
  candidates: p.candidates.map((c) => ({
    ...c,
    reason: plainEngineText(c.reason),
    reasons: c.reasons.map(plainEngineText),
    plan: c.plan.map(plainEngineText),
  })),
});

const plainRow = (r: ItemScore): ItemScore => ({
  ...r,
  reason: plainEngineText(r.reason),
  reasons: r.reasons.map(plainEngineText),
  docs: r.docs.map(plainRow),
  ...(r.pick && { pick: plainPick(r.pick) }),
});

/**
 * A stored report in today's words (D14 follow-up, 9 Dec): engine text without codes or maths,
 * and the two bus-factor sentences rebuilt from the stored numbers, so a scan from an earlier
 * version reads the same as a new one. The numbers themselves are never changed.
 */
export function forDisplay(report: TeamReport): TeamReport {
  const ranked = report.ranked.map(plainRow);
  const byId = new Map(allScores({ ...report, ranked }).map((x) => [x.id, x]));
  const team = report.team.name;
  return {
    ...report,
    ranked,
    critical: { ...report.critical, sentence: criticalSentence(team, report.critical, byId) },
    contrast: contrastSentence(team, report.critical, report.classic, byId),
  };
}

function attachDocs(
  scored: ItemScore[],
  units: readonly Unit[],
  settings: EngineSettings,
): ItemScore[] {
  const byId = new Map(scored.map((s) => [s.id, s]));
  const unitById = new Map(units.map((u) => [u.id, u]));
  const attached = new Set<string>();
  for (const s of scored) {
    if (s.kind !== 'page') continue;
    const host = (unitById.get(s.id)?.documents ?? [])
      .map((id) => byId.get(id))
      .filter((h): h is ItemScore => !!h && h.kind !== 'page')
      .sort((a, b) => b.I - a.I || a.id.localeCompare(b.id))[0];
    if (!host) continue;
    host.docs.push(s);
    attached.add(s.id);
  }
  const rows = scored.filter((s) => !attached.has(s.id));
  for (const row of rows) {
    if (!row.docs.length) continue;
    row.docs.sort((a, b) => b.F - a.F || a.id.localeCompare(b.id));
    const parts = row.docs.map((d) => {
      const names = list(d.knowers.map((k) => k.name));
      const who = !d.knowers.length
        ? 'nobody holds a knower’s share'
        : d.knowers.length === 1
          ? `known only by ${names}`
          : `known by ${names}`;
      return `linked doc '${d.title}': ${who}`;
    });
    const top = row.docs[0] as ItemScore;
    if (top.F > row.ownF) {
      row.F = top.F;
      row.label = labelOf(top.F, settings);
      parts[0] += ' (the doc is the riskier part)';
    }
    row.reasons = [...row.reasons, ...parts];
    row.reason = row.reasons.join(' · ');
  }
  return rows;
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

/** "1 other person", "2 other people", "1 other pair of people", "3 other groups of 3 people". */
function otherGroups(n: number, size: number): string {
  if (size === 1) return `${n} other ${n === 1 ? 'person' : 'people'}`;
  const unit = size === 2 ? (n === 1 ? 'pair' : 'pairs') : n === 1 ? 'group' : 'groups';
  return `${n} other ${unit} of ${size} people`;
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
    (others ? `, and ${otherGroups(others, r6.value)} would stall other work` : '') +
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
  const who = top.people.map((p) => p.name).join(' and ');
  const survives = r7.value - 1 === 1 ? 'any one person' : `any ${people(r7.value - 1)}`;
  return (
    `The classic truck factor says ${team} survives ${survives} being out. ` +
    `But just ${r6.value === 1 ? `one absence (${who}) stalls` : `${r6.value} absences (${who}) stall`} ${goal || due ? what : `'${item?.title ?? ''}'`}.`
  );
}
