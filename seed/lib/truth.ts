// Builds seed/ground-truth.json from the spec. Every claim that can be derived from the raw
// touches (knowers, live, critical, workload, stall lists, bus factors) is re-derived here and
// compared with the hand-written expectation; a mismatch throws, so the spec cannot contradict
// itself. Judgement calls (fragility label, understudy) are copied, then sanity-checked.
import {
  parseOffset,
  parseWindow,
  type Epic,
  type Fragility,
  type Page,
  type Settings,
  type Spec,
} from './spec';

export interface Touch {
  person: string;
  kind: 'created' | 'assigned' | 'edited' | 'commented';
}

export interface TruthItem {
  id: string;
  kind: 'epic' | 'page';
  space: string;
  team: string;
  title: string;
  live: boolean;
  goalLinked: boolean;
  dueOffsetDays: number | null;
  critical: boolean;
  importance: number;
  knowers: string[];
  dampened: string[];
  fragility: Fragility;
  understudy: string | null;
  tests: string;
  reason: string;
}

export interface GroundTruth {
  $schema: string;
  version: number;
  source: string;
  seedLabel: string;
  notes: string[];
  settings: Settings;
  people: {
    key: string;
    name: string;
    team: string;
    openAssigned: number;
    overloaded: boolean;
    broadcaster: boolean;
    doer: boolean;
  }[];
  teams: { key: string; name: string; members: string[] }[];
  rules: { id: string; text: string }[];
  items: TruthItem[];
  busFactors: {
    team: string;
    critical: { value: number; orphanedBy: string[]; reason: string };
    classic: { value: number; removed: string[]; orphanedShare: number; totalWeight: number };
  }[];
  absences: {
    id: string;
    out: string[];
    window: { fromOffsetDays: number; toOffsetDays: number };
    stalls: string[];
    understudies: Record<string, string>;
    noCoverInsideTeam: string[];
    crossTeam: Record<string, string>;
    reason: string;
  }[];
  decisions: Spec['decisions'];
}

const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort();

export function epicTouches(spec: Spec, e: Epic): Touch[] {
  const children = spec.items.filter((i) => i.epic === e.id);
  return [e, ...children].flatMap((w) => [
    { person: w.creator, kind: 'created' as const },
    ...(w.assignee ? [{ person: w.assignee, kind: 'assigned' as const }] : []),
    ...(w.comments ?? []).map((c) => ({ person: c.author, kind: 'commented' as const })),
  ]);
}

export function pageTouches(p: Page): Touch[] {
  return [
    { person: p.creator, kind: 'created' },
    ...p.editors.map((k) => ({ person: k, kind: 'edited' as const })),
    ...(p.comments ?? []).map((c) => ({ person: c.author, kind: 'commented' as const })),
  ];
}

/** People with a created/assigned/edited touch on live work (rule R2: only they can be picked). */
export function findDoers(spec: Spec): string[] {
  const liveEpics = new Set(spec.epics.filter((e) => e.status !== 'done').map((e) => e.id));
  const liveWork = [
    ...spec.epics.filter((e) => liveEpics.has(e.id)),
    ...spec.items.filter((i) => (i.epic ? liveEpics.has(i.epic) : i.status !== 'done')),
  ];
  return sorted([
    ...liveWork.flatMap((w) => [w.creator, w.assignee ?? w.creator]),
    ...spec.pages.flatMap((p) => [p.creator, ...p.editors]),
  ]);
}

/**
 * Broadcasters (rule R1): no created/assigned/edited touch anywhere, and comments on at least
 * half of the tracked items.
 */
export function findBroadcasters(spec: Spec): string[] {
  const touchSets = [
    ...spec.epics.map((e) => epicTouches(spec, e)),
    ...spec.pages.map(pageTouches),
  ];
  const doers = new Set([
    ...touchSets
      .flat()
      .filter((t) => t.kind !== 'commented')
      .map((t) => t.person),
    ...spec.items.filter((i) => !i.epic).flatMap((i) => [i.creator, i.assignee ?? i.creator]),
  ]);
  return spec.people
    .map((p) => p.key)
    .filter((k) => !doers.has(k))
    .filter((k) => {
      const reached = touchSets.filter((ts) => ts.some((t) => t.person === k)).length;
      return reached >= touchSets.length / 2;
    });
}

export function openAssigned(spec: Spec, person: string): number {
  return [...spec.epics, ...spec.items].filter((w) => w.assignee === person && w.status !== 'done')
    .length;
}

/**
 * Critical bus factor (R6): greedily remove the member who orphans the most critical items
 * until at least one is orphaned. Returns the removed members, or null if none can be orphaned.
 */
export function greedyBusFactor(
  members: string[],
  critical: { knowers: string[] }[],
): string[] | null {
  const removed: string[] = [];
  const orphans = (gone: string[]) =>
    critical.filter((i) => i.knowers.every((k) => gone.includes(k))).length;
  while (removed.length < members.length) {
    const candidates = members.filter((m) => !removed.includes(m)).sort();
    let best = candidates[0];
    for (const m of candidates)
      if (best === undefined || orphans([...removed, m]) > orphans([...removed, best])) best = m;
    if (best === undefined) break;
    removed.push(best);
    if (orphans(removed) > 0) return removed;
  }
  return null;
}

/**
 * Classic greedy truck factor (R7, Avelino et al. 2016): repeatedly remove the member who knows
 * the most not-yet-orphaned weight, until more than half of the total weight is orphaned.
 */
export function classicTruckFactor(
  members: string[],
  items: { knowers: string[]; weight: number }[],
): { value: number; removed: string[]; orphanedShare: number; totalWeight: number } {
  const total = items.reduce((n, i) => n + i.weight, 0);
  const removed: string[] = [];
  const isOrphan = (i: { knowers: string[] }) => i.knowers.every((k) => removed.includes(k));
  const orphanedWeight = () => items.filter(isOrphan).reduce((n, i) => n + i.weight, 0);
  while (total > 0 && orphanedWeight() <= total / 2 && removed.length < members.length) {
    const open = items.filter((i) => !isOrphan(i));
    const known = (m: string) =>
      open.filter((i) => i.knowers.includes(m)).reduce((n, i) => n + i.weight, 0);
    const candidates = members.filter((m) => !removed.includes(m)).sort();
    let best = candidates[0];
    for (const m of candidates) if (best === undefined || known(m) > known(best)) best = m;
    if (best === undefined) break;
    removed.push(best);
  }
  const share = total > 0 ? orphanedWeight() / total : 0;
  return {
    value: removed.length,
    removed,
    orphanedShare: Math.round(share * 1000) / 1000,
    totalWeight: total,
  };
}

export function buildGroundTruth(spec: Spec): GroundTruth {
  const errors: string[] = [];
  const { settings } = spec;
  const broadcasters = findBroadcasters(spec);
  const doers = new Set(findDoers(spec));
  const teamOf = new Map(spec.people.map((p) => [p.key, p.team]));
  const spaceTeam = new Map(spec.spaces.jira.map((s) => [s.key, s.team]));
  const epicSpace = new Map(spec.epics.map((e) => [e.id, e.space]));
  const overloaded = new Set(
    spec.people.map((p) => p.key).filter((k) => openAssigned(spec, k) >= settings.overloadCap),
  );
  const goalLinked = new Set(spec.goal.linkedEpics);
  const w = settings.importanceWeights;

  const derive = (
    id: string,
    touches: Touch[],
    x: { fragility: Fragility; knowers: string[]; understudy: string | null },
    live: boolean,
  ) => {
    const people = touches.map((t) => t.person);
    // R2: only a non-comment touch (created, assigned, edited) can make a knower.
    const doing = touches.filter((t) => t.kind !== 'commented').map((t) => t.person);
    const knowers = sorted(doing.filter((k) => !broadcasters.includes(k)));
    const dampened = sorted(people.filter((k) => broadcasters.includes(k)));
    if (knowers.join() !== sorted(x.knowers).join())
      errors.push(`${id}: expected knowers [${sorted(x.knowers)}], touches give [${knowers}]`);
    if (x.fragility === 'high' && (knowers.length !== 1 || !live))
      errors.push(`${id}: high fragility needs exactly one knower on live work`);
    if (!live && x.fragility !== 'low') errors.push(`${id}: work that is not live must be low`);
    if (x.understudy !== null) {
      // R9: a backup is someone who doesn't know the item yet; knowers are already cover.
      if (knowers.includes(x.understudy)) errors.push(`${id}: understudy is already a knower (R9)`);
      if (overloaded.has(x.understudy)) errors.push(`${id}: understudy is overloaded (R3)`);
      if (!doers.has(x.understudy)) errors.push(`${id}: understudy is comment-only (R2)`);
    } else if (x.fragility !== 'low') errors.push(`${id}: ${x.fragility} item needs an understudy`);
    return { knowers, dampened };
  };

  const items: TruthItem[] = [
    ...spec.epics.map((e) => {
      const live = e.status !== 'done';
      const isGoal = goalLinked.has(e.id);
      if (Boolean(e.goalLinked) !== isGoal) errors.push(`${e.id}: goalLinked disagrees with goal`);
      const due = e.due === undefined ? null : parseOffset(e.due);
      const dueSoon = due !== null && due <= settings.criticalDueDays;
      return {
        id: e.id,
        kind: 'epic' as const,
        space: e.space,
        team: spaceTeam.get(e.space) ?? '',
        title: e.title,
        live,
        goalLinked: isGoal,
        dueOffsetDays: due,
        critical: live && (isGoal || dueSoon),
        importance: w.base + (isGoal ? w.goalLinked : 0) + (dueSoon ? w.dueSoon : 0),
        ...derive(e.id, epicTouches(spec, e), e.expected, live),
        fragility: e.expected.fragility,
        understudy: e.expected.understudy,
        tests: e.expected.tests,
        reason: e.expected.reason,
      };
    }),
    ...spec.pages.map((p) => {
      // A page belongs to the team of the epic it documents, else to its creator's team.
      const related = p.relatesTo ? epicSpace.get(p.relatesTo) : undefined;
      return {
        id: p.id,
        kind: 'page' as const,
        space: spec.spaces.confluence[0]?.key ?? '',
        team: (related ? spaceTeam.get(related) : teamOf.get(p.creator)) ?? '',
        title: p.title,
        live: true,
        goalLinked: false,
        dueOffsetDays: null,
        critical: false,
        importance: w.base,
        ...derive(p.id, pageTouches(p), p.expected, true),
        fragility: p.expected.fragility,
        understudy: p.expected.understudy,
        tests: p.expected.tests,
        reason: p.expected.reason,
      };
    }),
  ];

  // Stall list = live tracked items whose every knower is out.
  const absences = spec.absences.map((a) => {
    const stalls = items
      .filter((i) => i.live && i.knowers.every((k) => a.out.includes(k)))
      .map((i) => i.id);
    if (sorted(stalls).join() !== sorted(a.stalls).join())
      errors.push(
        `absence ${a.id}: expected stalls [${sorted(a.stalls)}], derived [${sorted(stalls)}]`,
      );
    for (const [id, who] of Object.entries({ ...a.understudies, ...a.crossTeam })) {
      if (a.out.includes(who)) errors.push(`absence ${a.id}: ${id} understudy ${who} is out`);
    }
    for (const id of a.noCoverInsideTeam ?? []) {
      const team = items.find((i) => i.id === id)?.team;
      const cover = spec.people.filter(
        (p) =>
          p.team === team && !a.out.includes(p.key) && !overloaded.has(p.key) && doers.has(p.key),
      );
      if (cover.length) errors.push(`absence ${a.id}: ${id} still has in-team cover`);
      const cross = a.crossTeam?.[id];
      if (!cross || teamOf.get(cross) === team)
        errors.push(`absence ${a.id}: ${id} needs a cross-team suggestion`);
    }
    return {
      id: a.id,
      out: a.out,
      window: parseWindow(a.window),
      stalls: sorted(a.stalls),
      understudies: a.understudies ?? {},
      noCoverInsideTeam: a.noCoverInsideTeam ?? [],
      crossTeam: a.crossTeam ?? {},
      reason: a.reason,
    };
  });

  const busFactors = spec.busFactors.map((b) => {
    const members = spec.people.filter((p) => p.team === b.team).map((p) => p.key);
    const teamLive = items.filter((i) => i.live && i.team === b.team);
    const removed =
      greedyBusFactor(
        members,
        teamLive.filter((i) => i.critical),
      ) ?? [];
    if (removed.length !== b.value)
      errors.push(`bus factor ${b.team}: expected ${b.value}, greedy gives ${removed.length}`);
    return {
      team: b.team,
      critical: { value: b.value, orphanedBy: removed, reason: b.reason },
      classic: classicTruckFactor(
        members,
        teamLive.map((i) => ({ knowers: i.knowers, weight: i.importance })),
      ),
    };
  });

  if (errors.length) throw new Error(`ground truth is inconsistent:\n- ${errors.join('\n- ')}`);

  return {
    $schema: './ground-truth.schema.json',
    version: spec.version,
    source: 'seed/northwind.yaml',
    seedLabel: spec.seedLabel,
    notes: [
      'Generated by `npm run truth:build`. Do not edit by hand.',
      'Tracked items are epics and Confluence pages; an epic aggregates touches on its children.',
      'No backdating: all content is authored within a few days, so no answer depends on recency.',
      'All dates are day offsets from a reference date (the seed date, or "today" in sample mode).',
      'Overdue live work counts as critical.',
    ],
    settings,
    people: spec.people.map((p) => ({
      key: p.key,
      name: p.name,
      team: p.team,
      openAssigned: openAssigned(spec, p.key),
      overloaded: overloaded.has(p.key),
      broadcaster: broadcasters.includes(p.key),
      doer: doers.has(p.key),
    })),
    teams: spec.teams.map((t) => ({
      key: t.key,
      name: t.name,
      members: spec.people.filter((p) => p.team === t.key).map((p) => p.key),
    })),
    rules: spec.rules,
    items,
    busFactors,
    absences,
    decisions: spec.decisions,
  };
}

/** Stable serialisation: same spec, same bytes. */
export function serialize(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
