// PICK: the best backup ("understudy") for one unit of work, from the knowledge graph (D10).
//
//   score(c) = closeness(c) + sameTeamBonus · [c shares a team with a covered knower]
//                           − workloadPenalty · min(1, open(c) / overloadCap)
//
//   closeness(c) = ppr(c) / max ppr over the evaluated candidates, where ppr is Personalized
//   PageRank seeded at the unit, on a graph of people and items:
//     person–item: Σ b · e^(−age/τ) over knowledge edges (Step 2 weights; never comments),
//                  plus consent edges (pledged / trained), the same weights K uses
//     item–item:   parent–child, issue links, page → documented item (weight 1). Goal links
//                  are left out: a goal makes work important (I), it doesn't make the people
//                  under one goal know each other's work (D10).
//   restart 0.15, 20 iterations from the unit, nodes in sorted order: deterministic.
//
// Who can be picked: humans of the team or a linked team (the R6/R7 pool), never a current
// knower of the unit (R9: knowers already count as cover), never someone who is out, never
// comment-only (R2). Over the overload cap (R3) is never picked, only shown as "over capacity";
// a declined candidate is suppressed for that unit for 30 days.
import { ageDays, baseWeight, findBroadcasters } from './knowledge';
import { list } from './reasons';
import { buildScope, planDocs, type Scope, type Unit } from './scope';
import type { EngineSettings } from './settings';
import type { Edge, Snapshot } from './types';

export type ConsentState = 'requested' | 'pledged' | 'trained' | 'declined' | 'expired';

/** The latest consent record for a unit and a candidate (stored in SQL, D5). */
export interface Consent {
  unitId: string;
  personId: string;
  state: ConsentState;
  /** ISO time of the last change. */
  at: string;
}

export type CandidateStatus = 'eligible' | 'over capacity' | 'declined';

export interface Candidate {
  id: string;
  name: string;
  score: number;
  closeness: number;
  sameTeam: boolean;
  /** Open assigned items, site-wide; 0 when unknown (see openUnknown). */
  open: number;
  /** D23: the site-wide count failed: no workload penalty, never "over capacity", said so. */
  openUnknown?: boolean;
  status: CandidateStatus;
  consent: ConsentState | null;
  /** Items near this unit that the candidate works on, by title (most relevant first). */
  linkedItems: string[];
  /** Other units the candidate and a covered knower both work on. */
  sharedWith: { knower: string; items: string[] } | null;
  reasons: string[];
  reason: string;
  /** The learn-by-doing plan if this candidate becomes the backup. */
  plan: string[];
  /** Chosen by a lead ("Ask someone else"), not suggested by PICK. */
  manual?: boolean;
  /** No linked or shared work and little graph proximity: gets the longer orientation plan. */
  newToWork?: boolean;
}

export interface UnderstudyPick {
  unitId: string;
  /** The people being covered: the unit's knowers, plus anyone marked out. */
  covering: { id: string; name: string }[];
  /** Best first: eligible candidates, then over-capacity and declined ones for context. */
  candidates: Candidate[];
  /** Why nobody qualifies, or null when there is at least one eligible candidate. */
  noSafeBackup: string | null;
  plan: string[];
}

export interface PickOptions {
  settings: EngineSettings;
  /** Open assigned work items per person, site-wide (graph); missing → counted in the snapshot. */
  workload?: Record<string, number>;
  consents?: readonly Consent[];
  /** People who are out (an absence); they and the knowers are covered, never picked. */
  out?: readonly string[];
  /** "Now" for the 30-day decline window. */
  now: string;
  /** How many eligible candidates to keep. */
  top?: number;
}

export const PICK = {
  restart: 0.15,
  iterations: 20,
  linkWeight: 1,
  sameTeamBonus: 0.25,
  workloadPenalty: 0.5,
  declineDays: 30,
} as const;

const KNOWLEDGE = new Set<Edge['type']>(['owns', 'created', 'assigned', 'edited', 'reported']);
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/** Open assigned work items per person, from the snapshot alone (the fallback). */
export function snapshotWorkload(s: Snapshot): Record<string, number> {
  const open = new Set(s.workItems.filter((w) => w.status !== 'done').map((w) => w.id));
  const out: Record<string, number> = {};
  const seen = new Set<string>();
  for (const e of s.edges)
    if (e.type === 'assigned' && open.has(e.targetId) && !seen.has(`${e.personId}|${e.targetId}`)) {
      seen.add(`${e.personId}|${e.targetId}`);
      out[e.personId] = (out[e.personId] ?? 0) + 1;
    }
  return out;
}

type Graph = Map<string, Map<string, number>>;

function addEdge(g: Graph, a: string, b: string, w: number) {
  if (a === b || w <= 0) return;
  for (const [x, y] of [
    [a, b],
    [b, a],
  ] as const) {
    const m = g.get(x) ?? new Map<string, number>();
    m.set(y, (m.get(y) ?? 0) + w);
    g.set(x, m);
  }
}

const P = (id: string) => `p:${id}`;
const I = (id: string) => `i:${id}`;

/** The people–items graph PICK walks. Exported for tests. */
export function buildGraph(s: Snapshot, scope: Scope, settings: EngineSettings): Graph {
  const g: Graph = new Map();
  const goalIds = new Set(s.goals.map((x) => x.id));
  for (const e of s.edges) {
    if (!scope.pool.has(e.personId)) continue;
    if (!KNOWLEDGE.has(e.type) && e.type !== 'pledged' && e.type !== 'trained') continue;
    const b = baseWeight(e, settings, goalIds.has(e.targetId));
    addEdge(
      g,
      P(e.personId),
      I(e.targetId),
      b * Math.exp(-ageDays(e.at, s.meta.referenceDate) / settings.tauDays),
    );
  }
  const w = PICK.linkWeight;
  for (const it of s.workItems) {
    if (it.parentId) addEdge(g, I(it.id), I(it.parentId), w);
    for (const l of it.links) addEdge(g, I(it.id), I(l.targetId), w);
  }
  for (const p of s.pages) for (const d of p.documents) addEdge(g, I(p.id), I(d), w);
  return g;
}

/** Personalized PageRank from `seed`; dangling mass returns to the seed. */
export function personalizedPageRank(
  g: Graph,
  seed: string,
  restart: number = PICK.restart,
): Map<string, number> {
  const nodes = [...new Set([seed, ...g.keys()])].sort();
  const out = new Map<string, number>(
    [...g].map(([n, m]) => [n, [...m.values()].reduce((a, b) => a + b, 0)]),
  );
  let r = new Map<string, number>([[seed, 1]]);
  for (let it = 0; it < PICK.iterations; it++) {
    const next = new Map<string, number>([[seed, restart]]);
    for (const n of nodes) {
      const mass = (r.get(n) ?? 0) * (1 - restart);
      if (!mass) continue;
      const nbrs = g.get(n);
      const total = out.get(n) ?? 0;
      if (!nbrs || !total) {
        next.set(seed, (next.get(seed) ?? 0) + mass);
        continue;
      }
      for (const [m, w] of [...nbrs].sort(([a], [b]) => a.localeCompare(b)))
        next.set(m, (next.get(m) ?? 0) + (mass * w) / total);
    }
    r = next;
  }
  return r;
}

/**
 * The ablation's closeness (settings.pick.proximity 'coactivity'): for each person, how many
 * other units they share a knowledge edge on with a covered knower. Keyed like the PPR map.
 */
function coactivity(scope: Scope, unitId: string, covered: readonly string[]): Map<string, number> {
  const unitsOf = new Map<string, Set<string>>();
  for (const e of scope.edges)
    if (KNOWLEDGE.has(e.type) && e.unitId !== unitId)
      unitsOf.set(e.personId, (unitsOf.get(e.personId) ?? new Set()).add(e.unitId));
  const coveredUnits = new Set(covered.flatMap((k) => [...(unitsOf.get(k) ?? [])]));
  return new Map(
    [...unitsOf].map(([p, us]) => [P(p), [...us].filter((u) => coveredUnits.has(u)).length]),
  );
}

/** R2: people with a created, assigned, edited or owner edge on live work, in any team. */
function doersOf(s: Snapshot, scope: Scope): Set<string> {
  const live = new Set(scope.allUnits.filter((u) => u.live).map((u) => u.id));
  return new Set(
    s.edges
      .filter((e) => KNOWLEDGE.has(e.type) && live.has(scope.unitOf.get(e.targetId) ?? ''))
      .map((e) => e.personId),
  );
}

const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** Everything PICK needs about a unit and who is covered, shared by suggested and manual picks. */
function pickContext(
  snapshot: Snapshot,
  unitId: string,
  knowerIds: readonly string[],
  opts: PickOptions,
) {
  const { settings } = opts;
  const scope = buildScope(snapshot);
  const unit = scope.allUnits.find((u) => u.id === unitId);
  if (!unit) throw new Error(`unknown unit ${unitId}`);
  const names = new Map(
    [...scope.pool.values()].map((p) => [p.id, p.name.split(' ')[0] ?? p.name]),
  );
  const nameOf = (id: string) => names.get(id) ?? id;
  const covered = [...new Set([...knowerIds, ...(opts.out ?? [])])];
  // One source of open items for every path (suggested, hand-picked, Rovo, simulator): the
  // scan's site-wide count, falling back to the team's own assignments.
  // D23: a site-wide scan never falls back to the scanned spaces for one person.
  const siteWide = snapshot.workloadSiteWide === true;
  const workload: Record<string, number> = {
    ...(siteWide ? {} : snapshotWorkload(snapshot)),
    ...(snapshot.workload ?? {}),
    ...(opts.workload ?? {}),
  };
  const broadcasters = findBroadcasters(scope, settings);
  const doers = doersOf(snapshot, scope);
  const consentOf = new Map(
    (opts.consents ?? []).filter((c) => c.unitId === unitId).map((c) => [c.personId, c]),
  );
  const ppr =
    settings.pick.proximity === 'coactivity'
      ? coactivity(scope, unitId, covered)
      : personalizedPageRank(
          buildGraph(snapshot, scope, settings),
          I(unitId),
          settings.pick.restart,
        );
  const pool = [...scope.pool.values()].filter(
    (p) => !covered.includes(p.id) && doers.has(p.id) && !broadcasters.has(p.id),
  );
  const maxPpr = Math.max(0, ...pool.map((p) => ppr.get(P(p.id)) ?? 0));
  const coveredTeams = new Set(
    (covered.length ? covered : scope.members.map((m) => m.id)).flatMap(
      (id) => snapshot.people.find((p) => p.id === id)?.teamIds ?? [],
    ),
  );
  if (!covered.length) coveredTeams.add(scope.team.id);
  const ctx = neighbourhood(snapshot, scope, unit);

  const evaluate = (p: { id: string; teamIds: string[] }): Candidate => {
    const closeness = maxPpr > 0 ? Math.min(1, (ppr.get(P(p.id)) ?? 0) / maxPpr) : 0;
    const sameTeam = p.teamIds.some((t) => coveredTeams.has(t));
    const openUnknown = siteWide && workload[p.id] === undefined;
    const open = workload[p.id] ?? 0;
    const score =
      closeness +
      (sameTeam ? PICK.sameTeamBonus : 0) -
      PICK.workloadPenalty * Math.min(1, open / settings.overloadCap);
    const consent = consentOf.get(p.id);
    const declined =
      consent?.state === 'declined' && daysBetween(consent.at, opts.now) < PICK.declineDays;
    const status: CandidateStatus =
      !openUnknown && open >= settings.overloadCap
        ? 'over capacity'
        : declined
          ? 'declined'
          : 'eligible';
    const linkedItems = ctx.linkedTitles(p.id);
    const sharedWith = ctx.sharedWith(p.id, covered, nameOf);
    // One rule for every surface (suggested, hand-picked, Rovo): no linked item and no work
    // shared with a knower → "new to this work", whatever their graph closeness.
    const newToWork = !linkedItems.length && !sharedWith;
    const reasons = candidateReasons(
      {
        linkedItems,
        sharedWith,
        sameTeam,
        open,
        openUnknown,
        status,
        unit,
        newToWork,
        nearest: closeness >= 0.5,
      },
      settings,
    );
    return {
      id: p.id,
      name: nameOf(p.id),
      score: round(score),
      closeness: round(closeness),
      sameTeam,
      open,
      ...(openUnknown && { openUnknown }),
      status,
      consent: consent?.state ?? null,
      linkedItems,
      sharedWith,
      reasons,
      reason: reasons.join(' · '),
      plan: [],
      ...(newToWork && { newToWork }),
    };
  };
  return { scope, unit, covered, nameOf, pool, evaluate, related: ctx.related };
}

/**
 * The people PICK may choose from for a unit (not a knower or out, a doer, not a broadcaster,
 * under the overload cap, not recently declined) and the unit's related items. The evaluation's
 * baselines choose from this same pool, so they are compared fairly (Step 5 A.5).
 */
export function candidatePool(
  snapshot: Snapshot,
  unitId: string,
  knowerIds: readonly string[],
  opts: PickOptions,
): { ids: string[]; related: Set<string> } {
  const { pool, evaluate, related } = pickContext(snapshot, unitId, knowerIds, opts);
  return {
    ids: pool
      .map(evaluate)
      .filter((c) => c.status === 'eligible')
      .map((c) => c.id),
    related,
  };
}

export function pickUnderstudies(
  snapshot: Snapshot,
  unitId: string,
  knowerIds: readonly string[],
  opts: PickOptions,
): UnderstudyPick {
  const { scope, unit, covered, nameOf, pool, evaluate } = pickContext(
    snapshot,
    unitId,
    knowerIds,
    opts,
  );
  const candidates = pool.map(evaluate);
  candidates.sort(
    (a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const shown = shortlist(candidates, opts.top ?? 3);
  const coveringPeople = covered.map((id) => ({ id, name: nameOf(id) }));
  const withPlans = shown.map((c) => ({
    ...c,
    plan: learnByDoing(snapshot, unit, c, covered, nameOf),
  }));
  const best = withPlans.find((c) => c.status === 'eligible');
  return {
    unitId,
    covering: coveringPeople,
    candidates: withPlans,
    noSafeBackup: best ? null : noBackupReason(candidates, scope, covered, nameOf),
    plan: best?.plan ?? [],
  };
}

/**
 * "Ask someone else": the people a lead may pick by hand: the team's human members (the R6/R7
 * scope) and the humans of teams sharing its spaces, never a current knower or anyone being
 * covered. New hires with no graph history are here.
 */
export function manualOptions(
  snapshot: Snapshot,
  knowerIds: readonly string[],
  out: readonly string[] = [],
): { id: string; name: string }[] {
  const covered = new Set([...knowerIds, ...out]);
  const scope = buildScope(snapshot);
  // The team's human members (R6/R7) and the humans of teams sharing its spaces (PICK's pool):
  // anyone PICK could suggest can also be picked, plus new hires with no history at all.
  const people = new Map([...scope.members, ...scope.pool.values()].map((p) => [p.id, p]));
  return [...people.values()]
    .filter((p) => !covered.has(p.id))
    .map((p) => ({ id: p.id, name: p.name.split(' ')[0] ?? p.name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * One person a lead picked, evaluated honestly with the same graph, workload and consent rules
 * as PICK: proximity, open items, over capacity or declined, "new to this work", and the plan
 * (longer, starting with orientation, for someone new). Never a knower or someone covered.
 */
export function evaluateBackup(
  snapshot: Snapshot,
  unitId: string,
  knowerIds: readonly string[],
  personId: string,
  opts: PickOptions,
): Candidate {
  const { scope, unit, covered, nameOf, evaluate } = pickContext(snapshot, unitId, knowerIds, opts);
  if (covered.includes(personId))
    throw new Error(
      `${nameOf(personId)} already knows this work or is out: pick someone else to back it up`,
    );
  const person = scope.members.find((p) => p.id === personId) ?? scope.pool.get(personId);
  if (!person)
    throw new Error('Only people in the team or a team sharing its spaces can back up its work');
  // Names for anyone in the team, even with no edges in the pool (a new hire).
  const name = person.name.split(' ')[0] ?? person.name;
  const c = { ...evaluate(person), name, manual: true };
  return { ...c, plan: learnByDoing(snapshot, unit, c, covered, nameOf) };
}

function candidateReasons(
  c: {
    linkedItems: string[];
    sharedWith: Candidate['sharedWith'];
    sameTeam: boolean;
    open: number;
    openUnknown?: boolean;
    status: CandidateStatus;
    unit: Unit;
    newToWork?: boolean;
    /** High graph closeness (PageRank) without direct work: said, so the pick is explained. */
    nearest?: boolean;
  },
  settings: EngineSettings,
): string[] {
  const parts: string[] = [];
  if (c.newToWork) parts.push('new to this work: no linked or shared work in the graph yet');
  const n = c.linkedItems.length;
  if (n)
    parts.push(
      `works on ${n === 1 ? 'an item' : `${n} items`} linked to ${c.unit.title} (${list(c.linkedItems.slice(0, 3))})`,
    );
  if (c.sharedWith) {
    const m = c.sharedWith.items.length;
    parts.push(
      m === 1
        ? `co-worked with ${c.sharedWith.knower} on ${c.sharedWith.items[0]}`
        : `co-worked with ${c.sharedWith.knower} on ${m} items`,
    );
  }
  if (c.newToWork && c.nearest) parts.push('nearest in the team’s work graph');
  if (c.sameTeam) parts.push('same team');
  parts.push(
    c.openUnknown
      ? 'open items unknown: Atlassian didn’t return their count'
      : `${c.open} open ${c.open === 1 ? 'item' : 'items'}`,
  );
  if (c.status === 'over capacity')
    parts.push(`over capacity: at or above the cap of ${settings.overloadCap} open items`);
  if (c.status === 'declined') parts.push('declined in the last 30 days');
  return parts;
}

/** What is near the unit, for reasons and the plan. */
function neighbourhood(s: Snapshot, scope: Scope, unit: Unit) {
  const items = new Map(s.workItems.map((w) => [w.id, w]));
  const pages = new Map(s.pages.map((p) => [p.id, p]));
  const titleOf = (id: string) => items.get(id)?.title ?? pages.get(id)?.title ?? id;
  const own = new Set(unit.itemIds);
  // Items one link away from the unit: issue links either way, and pages documenting it.
  const near = new Set<string>();
  for (const w of s.workItems)
    for (const l of w.links) {
      if (own.has(w.id) && !own.has(l.targetId)) near.add(l.targetId);
      if (own.has(l.targetId) && !own.has(w.id)) near.add(w.id);
    }
  for (const p of s.pages) if (p.documents.some((d) => own.has(d))) near.add(p.id);
  const knows = (person: string, ids: Set<string>) =>
    s.edges.some((e) => e.personId === person && KNOWLEDGE.has(e.type) && ids.has(e.targetId));
  const unitsOf = (person: string) =>
    new Set(
      scope.edges
        .filter((e) => e.personId === person && KNOWLEDGE.has(e.type) && e.unitId !== unit.id)
        .map((e) => e.unitId),
    );
  const unitTitle = new Map(scope.allUnits.map((u) => [u.id, u.title]));
  return {
    /** The unit's own items and everything one link away (for fair baselines too). */
    related: new Set([...own, ...near]),
    linkedTitles: (person: string) =>
      [...near]
        .filter((id) => knows(person, new Set([id])))
        .map(titleOf)
        .sort(),
    sharedWith: (
      person: string,
      covered: readonly string[],
      nameOf: (id: string) => string,
    ): Candidate['sharedWith'] => {
      const mine = unitsOf(person);
      let best: Candidate['sharedWith'] = null;
      for (const k of covered) {
        const both = [...unitsOf(k)]
          .filter((u) => mine.has(u))
          .map((u) => unitTitle.get(u) ?? u)
          .sort();
        if (both.length > (best?.items.length ?? 0)) best = { knower: nameOf(k), items: both };
      }
      return best;
    },
  };
}

function noBackupReason(
  all: Candidate[],
  scope: Scope,
  covered: readonly string[],
  nameOf: (id: string) => string,
): string {
  const over = all.filter((c) => c.status === 'over capacity').map((c) => c.name);
  const declined = all.filter((c) => c.status === 'declined').map((c) => c.name);
  const others = [...scope.pool.keys()].filter(
    (id) => !covered.includes(id) && !all.some((c) => c.id === id),
  );
  const parts = [
    over.length ? `${list(over)} ${over.length === 1 ? 'is' : 'are'} over capacity` : '',
    declined.length ? `${list(declined)} declined` : '',
    others.length ? `${list(others.map(nameOf))} only commented or did no work here` : '',
  ].filter(Boolean);
  return `No safe backup: ${parts.length ? parts.join('; ') : 'nobody else is in the team or a linked team'}.`;
}

/**
 * Learn-by-doing plan: 3–5 steps built only from the graph (real items, pages and people);
 * for someone new to the work, 4–6 steps starting with orientation (read the brief and docs →
 * shadow the knower → a reviewed item → own one). The LLM may polish wording; it never adds
 * steps.
 */
export function learnByDoing(
  s: Snapshot,
  unit: Unit,
  backup: Candidate,
  covered: readonly string[],
  nameOf: (id: string) => string,
): string[] {
  const items = new Map(s.workItems.map((w) => [w.id, w]));
  const pageTitle = new Map(s.pages.map((p) => [p.id, p.title]));
  const label = (id: string) => {
    const w = items.get(id);
    if (w) return w.key ? `${w.key} ${w.title}` : w.title;
    return `'${pageTitle.get(id) ?? id}'`;
  };
  const unitLabel = label(unit.id);
  const mentor = covered[0] ? nameOf(covered[0]) : 'the current owner';
  const assigneeOf = (id: string) =>
    s.edges.find((e) => e.type === 'assigned' && e.targetId === id)?.personId;
  // A page is learned through the work it documents.
  const workIds = unit.kind === 'page' ? unit.documents : [unit.id];
  const openChildren = s.workItems
    .filter((w) => w.parentId && workIds.includes(w.parentId) && w.status !== 'done')
    .sort(
      (a, b) =>
        (a.due ?? '9999').localeCompare(b.due ?? '9999') ||
        Number(b.status === 'in_progress') - Number(a.status === 'in_progress') ||
        a.title.localeCompare(b.title),
    );
  const docs = planDocs(s, unit).map((x) => `'${x.title}'`);
  if (backup.newToWork) {
    // Someone new: orientation, then shadow, then a reviewed item, then ownership.
    const [first, second, third] = openChildren;
    const read =
      unit.kind === 'page'
        ? `Orientation: read the brief and ${unitLabel}, then the work it documents`
        : `Orientation: read the brief for ${unitLabel}${docs.length ? ` and ${list(docs.slice(0, 2))}` : ''}`;
    const out = [read];
    const commented = s.comments
      .filter(
        (c) =>
          new Set([...unit.itemIds, ...workIds]).has(c.targetId) && covered.includes(c.authorId),
      )
      .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))[0];
    if (commented)
      out.push(`Read ${nameOf(commented.authorId)}'s comments on ${label(commented.targetId)}`);
    out.push(
      first
        ? `Shadow ${mentor} on ${label(first.id)}, then pair on it`
        : `Shadow ${mentor} on the next change to ${unitLabel}, then pair on it`,
    );
    const small = second ?? first;
    out.push(
      small
        ? `Take ${label(small.id)} yourself, with ${mentor} reviewing`
        : `Make a small change to ${unitLabel} yourself, with ${mentor} reviewing`,
    );
    const own = third;
    out.push(
      own
        ? `Own ${label(own.id)} end to end`
        : `Own the next piece of ${unitLabel} end to end, ${mentor} on call`,
    );
    return out.slice(0, 6);
  }
  const steps: string[] = [];
  if (unit.kind === 'page') steps.push(`Read ${unitLabel} with ${mentor}`);
  const [first, second] = openChildren;
  if (first) {
    const who = assigneeOf(first.id);
    const pair = who && covered.includes(who) ? nameOf(who) : mentor;
    steps.push(`Pair with ${pair} on ${label(first.id)} (child of ${label(first.parentId ?? '')})`);
  }
  if (unit.kind !== 'page') for (const d of docs) steps.push(`Read ${d}`);
  if (backup.linkedItems[0])
    steps.push(`Walk through how ${backup.linkedItems[0]} connects to ${unitLabel} with ${mentor}`);
  const scopeIds = new Set([...unit.itemIds, ...workIds]);
  const commented = s.comments
    .filter((c) => scopeIds.has(c.targetId) && covered.includes(c.authorId))
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))[0];
  if (commented)
    steps.push(`Read ${nameOf(commented.authorId)}'s comments on ${label(commented.targetId)}`);
  if (second) steps.push(`Take ${label(second.id)} yourself, with ${mentor} reviewing`);
  else steps.push(`Make the next change to ${unitLabel} yourself, with ${mentor} reviewing`);
  return steps.slice(0, 5);
}

/**
 * Picks for every fragile row (label high or medium), stored with the scan. A few extra
 * candidates are kept so a later decline can fall through to the next one without a rescan.
 */
export function picksForReport(
  snapshot: Snapshot,
  rows: readonly { id: string; label: string; knowers: { id: string }[] }[],
  opts: Omit<PickOptions, 'top'>,
): Record<string, UnderstudyPick> {
  const out: Record<string, UnderstudyPick> = {};
  for (const r of rows)
    if (r.label !== 'low')
      out[r.id] = pickUnderstudies(
        snapshot,
        r.id,
        r.knowers.map((k) => k.id),
        { ...opts, top: 5 },
      );
  return out;
}

/**
 * The pick as shown now: live consent states, declines in the last 30 days moved out, and the
 * best `top` eligible candidates first.
 */
/**
 * The best `top` eligible people, then everyone flagged (over capacity, declined) who works as
 * close to the item as the people picked. Flagged people are compared by closeness, not score:
 * the workload penalty is why they are flagged, so it must not also hide them (live, 8 Dec:
 * Ali, over capacity, vanished from Rovo's PAY-1 answer while the panel showed him).
 */
export function shortlist<C extends Pick<Candidate, 'status' | 'closeness'>>(
  candidates: readonly C[],
  top: number,
): C[] {
  const eligible = candidates.filter((c) => c.status === 'eligible').slice(0, top);
  const cutoff = eligible.length < top ? -Infinity : Math.min(...eligible.map((c) => c.closeness));
  return [
    ...eligible,
    ...candidates.filter((c) => c.status !== 'eligible' && c.closeness >= cutoff),
  ];
}

export function presentPick(
  pick: UnderstudyPick,
  consents: readonly Consent[],
  now: string,
  top = 3,
): UnderstudyPick {
  const mine = new Map(
    consents.filter((c) => c.unitId === pick.unitId).map((c) => [c.personId, c]),
  );
  const updated = pick.candidates.map((c): Candidate => {
    const consent = mine.get(c.id);
    const declined =
      consent?.state === 'declined' && daysBetween(consent.at, now) < PICK.declineDays;
    const status: CandidateStatus =
      c.status === 'over capacity' ? c.status : declined ? 'declined' : 'eligible';
    const reasons = c.reasons.filter((r) => r !== 'declined in the last 30 days');
    if (status === 'declined') reasons.push('declined in the last 30 days');
    return { ...c, status, consent: consent?.state ?? null, reasons, reason: reasons.join(' · ') };
  });
  const list_ = shortlist(updated, top);
  const eligible = list_.filter((c) => c.status === 'eligible');
  const rest = list_.filter((c) => c.status !== 'eligible');
  return {
    ...pick,
    candidates: [...eligible, ...rest],
    plan: eligible[0]?.plan ?? [],
    noSafeBackup: eligible.length
      ? null
      : (pick.noSafeBackup ??
        `No safe backup: ${list(rest.map((c) => `${c.name} (${c.status})`))}.`),
  };
}
