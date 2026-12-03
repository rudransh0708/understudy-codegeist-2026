// Builds seed/ground-truth.json from the spec. Every claim that can be derived from the raw
// touches (knowers, live, critical, workload, stall lists, bus factors) is re-derived here and
// compared with the hand-written expectation; a mismatch throws, so the spec cannot contradict
// itself. Judgement calls (fragility label, understudy) are copied, then sanity-checked.
import type { Epic, Fragility, Page, Spec } from './spec';

/** Open assigned items at or above this count make a person overloaded (rule R3). */
export const OVERLOAD_THRESHOLD = 15;
/** Due within this many days (or overdue) makes an item critical (rules R5, R6). */
export const CRITICAL_DUE_DAYS = 14;

export interface TruthItem {
  id: string;
  kind: 'epic' | 'page';
  space: string;
  title: string;
  live: boolean;
  goalLinked: boolean;
  dueOffsetDays: number | null;
  critical: boolean;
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
  people: {
    key: string;
    name: string;
    team: string;
    openAssigned: number;
    overloaded: boolean;
    broadcaster: boolean;
  }[];
  teams: { key: string; name: string; members: string[] }[];
  rules: { id: string; text: string }[];
  items: TruthItem[];
  busFactors: { team: string; value: number; orphanedBy: string[]; reason: string }[];
  absences: {
    id: string;
    out: string[];
    window: { from: string; to: string };
    stalls: string[];
    understudies: Record<string, string>;
    noCoverInsideTeam: string[];
    crossTeam: Record<string, string>;
    reason: string;
  }[];
  decisions: Spec['decisions'];
}

interface Touch {
  person: string;
  kind: 'created' | 'assigned' | 'edited' | 'commented';
}

const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort();

function epicTouches(spec: Spec, e: Epic): Touch[] {
  const children = spec.items.filter((i) => i.epic === e.id);
  return [e, ...children].flatMap((w) => [
    { person: w.creator, kind: 'created' as const },
    { person: w.assignee, kind: 'assigned' as const },
    ...(w.comments ?? []).map((c) => ({ person: c.author, kind: 'commented' as const })),
  ]);
}

function pageTouches(p: Page): Touch[] {
  return [
    { person: p.creator, kind: 'created' },
    ...p.editors.map((k) => ({ person: k, kind: 'edited' as const })),
    ...(p.comments ?? []).map((c) => ({ person: c.author, kind: 'commented' as const })),
  ];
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
  const standalone = spec.items.filter((i) => !i.epic);
  const doers = new Set([
    ...touchSets
      .flat()
      .filter((t) => t.kind !== 'commented')
      .map((t) => t.person),
    ...standalone.flatMap((i) => [i.creator, i.assignee]),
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

/** Greedy truck factor over critical live items (rule R6). Returns the removed members. */
export function greedyBusFactor(
  members: string[],
  critical: { knowers: string[] }[],
): string[] | null {
  const removed: string[] = [];
  const orphaned = () => critical.filter((i) => i.knowers.every((k) => removed.includes(k)));
  while (removed.length < members.length) {
    // Remove the member whose absence (together with those already removed) orphans most.
    let best: string | null = null;
    let bestCount = -1;
    for (const m of members.filter((x) => !removed.includes(x))) {
      const n = critical.filter((i) =>
        i.knowers.every((k) => k === m || removed.includes(k)),
      ).length;
      if (n > bestCount || (n === bestCount && best !== null && m < best)) {
        best = m;
        bestCount = n;
      }
    }
    if (best === null) break;
    removed.push(best);
    if (orphaned().length > 0) return removed;
  }
  return null;
}

export function buildGroundTruth(spec: Spec): GroundTruth {
  const errors: string[] = [];
  const broadcasters = findBroadcasters(spec);
  const teamOf = new Map(spec.people.map((p) => [p.key, p.team]));
  const spaceTeam = new Map(spec.spaces.jira.map((s) => [s.key, s.team]));
  const overloaded = new Set(
    spec.people.map((p) => p.key).filter((k) => openAssigned(spec, k) >= OVERLOAD_THRESHOLD),
  );
  const goalLinked = new Set(spec.goal.linkedEpics);

  const derive = (
    id: string,
    touches: Touch[],
    x: { fragility: Fragility; knowers: string[]; understudy: string | null },
    live: boolean,
  ) => {
    const knowers = sorted(touches.map((t) => t.person).filter((k) => !broadcasters.includes(k)));
    const dampened = sorted(touches.map((t) => t.person).filter((k) => broadcasters.includes(k)));
    if (knowers.join() !== sorted(x.knowers).join())
      errors.push(`${id}: expected knowers [${sorted(x.knowers)}], touches give [${knowers}]`);
    if (x.fragility === 'high' && (knowers.length !== 1 || !live))
      errors.push(`${id}: high fragility needs exactly one knower on live work`);
    if (!live && x.fragility !== 'low') errors.push(`${id}: work that is not live must be low`);
    if (x.understudy !== null) {
      if (knowers.includes(x.understudy) && knowers.length === 1)
        errors.push(`${id}: understudy is the only knower`);
      if (overloaded.has(x.understudy)) errors.push(`${id}: understudy is overloaded (R3)`);
      if (broadcasters.includes(x.understudy)) errors.push(`${id}: understudy is a broadcaster`);
    } else if (x.fragility !== 'low') errors.push(`${id}: ${x.fragility} item needs an understudy`);
    return { knowers, dampened };
  };

  const items: TruthItem[] = [
    ...spec.epics.map((e) => {
      const live = e.status !== 'done';
      const isGoal = goalLinked.has(e.id);
      if (Boolean(e.goalLinked) !== isGoal) errors.push(`${e.id}: goalLinked disagrees with goal`);
      const due = e.dueOffsetDays ?? null;
      return {
        id: e.id,
        kind: 'epic' as const,
        space: e.space,
        title: e.title,
        live,
        goalLinked: isGoal,
        dueOffsetDays: due,
        critical: live && (isGoal || (due !== null && due <= CRITICAL_DUE_DAYS)),
        ...derive(e.id, epicTouches(spec, e), e.expected, live),
        fragility: e.expected.fragility,
        understudy: e.expected.understudy,
        tests: e.expected.tests,
        reason: e.expected.reason,
      };
    }),
    ...spec.pages.map((p) => ({
      id: p.id,
      kind: 'page' as const,
      space: spec.spaces.confluence[0]?.key ?? '',
      title: p.title,
      live: true,
      goalLinked: false,
      dueOffsetDays: null,
      critical: false,
      ...derive(p.id, pageTouches(p), p.expected, true),
      fragility: p.expected.fragility,
      understudy: p.expected.understudy,
      tests: p.expected.tests,
      reason: p.expected.reason,
    })),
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
      const item = items.find((i) => i.id === id);
      const team = item ? spaceTeam.get(item.space) : undefined;
      const cover = spec.people.filter(
        (p) =>
          p.team === team &&
          !a.out.includes(p.key) &&
          !overloaded.has(p.key) &&
          !broadcasters.includes(p.key),
      );
      if (cover.length) errors.push(`absence ${a.id}: ${id} still has in-team cover`);
      const cross = a.crossTeam?.[id];
      if (!cross || teamOf.get(cross) === team)
        errors.push(`absence ${a.id}: ${id} needs a cross-team suggestion`);
    }
    return {
      id: a.id,
      out: a.out,
      window: a.window,
      stalls: sorted(a.stalls),
      understudies: a.understudies ?? {},
      noCoverInsideTeam: a.noCoverInsideTeam ?? [],
      crossTeam: a.crossTeam ?? {},
      reason: a.reason,
    };
  });

  const busFactors = spec.busFactors.map((b) => {
    const members = spec.people.filter((p) => p.team === b.team).map((p) => p.key);
    const critical = items.filter((i) => i.critical && spaceTeam.get(i.space) === b.team);
    const removed = greedyBusFactor(members, critical) ?? [];
    if (removed.length !== b.value)
      errors.push(`bus factor ${b.team}: expected ${b.value}, greedy gives ${removed.length}`);
    return { team: b.team, value: b.value, orphanedBy: removed, reason: b.reason };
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
      'dueOffsetDays counts from the seed date; overdue live work counts as critical.',
    ],
    people: spec.people.map((p) => ({
      key: p.key,
      name: p.name,
      team: p.team,
      openAssigned: openAssigned(spec, p.key),
      overloaded: overloaded.has(p.key),
      broadcaster: broadcasters.includes(p.key),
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
