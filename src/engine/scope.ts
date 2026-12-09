// Which work and which people a team scan covers.
//
// - Units of work: epics (with every child folded in), Confluence pages, and work items with no
//   epic. Goals are context (they make work important) and are not ranked.
// - A unit belongs to a team through its space. In a space linked to several teams (a shared
//   Confluence space), a page belongs to the team of the work it documents, else to its
//   creator's team; that is the rule seed/ground-truth.json uses.
// - People: human ('atlassian') members of every team linked to the team's spaces. Bots, apps,
//   and anyone outside those teams (such as a site admin) never contribute knowledge.
// - Absence maths (R6/R7) only ever removes the scoped team's own members.
import type { Edge, Page, Person, Priority, Snapshot, Team, WorkItem } from './types';

export interface Unit {
  id: string;
  kind: 'epic' | 'workItem' | 'page';
  key: string | null;
  title: string;
  /** R4: a done epic (and its children) or a done work item is not live. */
  live: boolean;
  /** The unit's own id plus every child folded into it. */
  itemIds: string[];
  /** Earliest due date of the unit or its live children. */
  due: string | null;
  goalIds: string[];
  priority: Priority | null;
  openChildren: number;
  /** Live units outside this one that it blocks. */
  blocks: string[];
  /** For pages: the units they document. */
  documents: string[];
}

export interface Scope {
  team: Team;
  /** The team's human members: the people whose absence R6/R7 simulate. */
  members: Person[];
  /** Every human whose edges count, by id. */
  pool: Map<string, Person>;
  /** The team's units, live or not, in snapshot order. */
  units: Unit[];
  /** Every unit in the snapshot, any team (a page may document another team's epic). */
  allUnits: Unit[];
  /** Item id → unit id, for every item of every unit in the snapshot (any team). */
  unitOf: Map<string, string>;
  /** Edges on the team's units by people in the pool, mapped to unit ids. */
  edges: (Edge & { unitId: string })[];
  /** Edges dropped because the person is a bot or outside the pool. */
  excludedEdges: number;
}

const PRIORITY_RANK: Record<Priority, number> = {
  highest: 5,
  high: 4,
  medium: 3,
  low: 2,
  lowest: 1,
};

const maxPriority = (ps: (Priority | null)[]): Priority | null =>
  ps.reduce<Priority | null>(
    (best, p) => (p && (!best || PRIORITY_RANK[p] > PRIORITY_RANK[best]) ? p : best),
    null,
  );

const minDate = (ds: (string | null)[]): string | null =>
  ds.reduce<string | null>((m, d) => (d && (!m || d < m) ? d : m), null);

/** Walks parents up to the top-level item: an epic, or a work item with no epic. */
function rootOf(item: WorkItem, byId: Map<string, WorkItem>): WorkItem {
  let cur = item;
  const seen = new Set<string>();
  while (cur.parentId && !seen.has(cur.id)) {
    seen.add(cur.id);
    const parent = byId.get(cur.parentId);
    if (!parent) break;
    cur = parent;
  }
  return cur;
}

export function buildUnits(s: Snapshot): { units: Unit[]; unitOf: Map<string, string> } {
  const byId = new Map(s.workItems.map((w) => [w.id, w]));
  const unitOf = new Map<string, string>();
  const groups = new Map<string, WorkItem[]>();
  for (const w of s.workItems) {
    const root = rootOf(w, byId);
    unitOf.set(w.id, root.id);
    groups.set(root.id, [...(groups.get(root.id) ?? []), w]);
  }
  for (const p of s.pages) unitOf.set(p.id, p.id);

  const units: Unit[] = [];
  for (const [rootId, items] of groups) {
    const root = byId.get(rootId) as WorkItem;
    const live = root.status !== 'done';
    const liveItems = items.filter((i) => i.status !== 'done');
    const children = items.filter((i) => i.id !== rootId);
    units.push({
      id: rootId,
      kind: root.kind,
      key: root.key,
      title: root.title,
      live,
      itemIds: items.map((i) => i.id),
      due: minDate(live ? liveItems.map((i) => i.due) : [root.due]),
      goalIds: [...new Set(items.flatMap((i) => i.goalIds))].sort(),
      priority: maxPriority((live ? liveItems : [root]).map((i) => i.priority)),
      openChildren: children.filter((c) => c.status !== 'done').length,
      blocks: [],
      documents: [],
    });
  }
  // Blocking links point at live units other than the unit itself.
  const liveUnit = new Set(units.filter((u) => u.live).map((u) => u.id));
  for (const u of units) {
    const targets = u.itemIds
      .flatMap((id) => byId.get(id)?.links ?? [])
      .filter((l) => l.type === 'blocks')
      .map((l) => unitOf.get(l.targetId))
      .filter((t): t is string => !!t && t !== u.id && liveUnit.has(t));
    u.blocks = [...new Set(targets)].sort();
  }
  for (const p of s.pages) units.push(pageUnit(p, unitOf));
  return { units, unitOf };
}

function pageUnit(p: Page, unitOf: Map<string, string>): Unit {
  return {
    id: p.id,
    kind: 'page',
    key: null,
    title: p.title,
    live: true,
    itemIds: [p.id],
    due: null,
    goalIds: [],
    priority: null,
    openChildren: 0,
    blocks: [],
    documents: [
      ...new Set(p.documents.map((d) => unitOf.get(d)).filter((d): d is string => !!d)),
    ].sort(),
  };
}

/** Teams a unit belongs to (see the header comment). */
export function teamsOfUnit(
  u: Unit,
  s: Snapshot,
  spaceOf: (unitId: string) => string | undefined,
  creatorsOf: (unitId: string) => string[],
): string[] {
  const teamsBySpace = (spaceId: string | undefined) =>
    spaceId ? s.teams.filter((t) => t.spaceIds.includes(spaceId)).map((t) => t.id) : [];
  const direct = teamsBySpace(spaceOf(u.id));
  if (direct.length <= 1) return direct;
  const viaDocs = [...new Set(u.documents.flatMap((d) => teamsBySpace(spaceOf(d))))].filter((t) =>
    direct.includes(t),
  );
  if (viaDocs.length) return viaDocs.sort();
  const people = new Map(s.people.map((p) => [p.id, p]));
  const viaCreator = creatorsOf(u.id)
    .flatMap((c) => people.get(c)?.teamIds ?? [])
    .filter((t) => direct.includes(t));
  return viaCreator.length ? [...new Set(viaCreator)].sort() : direct;
}

export function buildScope(s: Snapshot): Scope {
  const team = s.teams.find((t) => t.id === s.scope.teamId);
  if (!team) throw new Error(`team ${s.scope.teamId} is not in the snapshot`);
  const humans = new Map(
    s.people.filter((p) => p.accountType === 'atlassian').map((p) => [p.id, p]),
  );
  const neighbourTeams = s.teams.filter((t) => t.spaceIds.some((sp) => team.spaceIds.includes(sp)));
  const pool = new Map<string, Person>();
  for (const t of neighbourTeams)
    for (const id of t.memberIds) {
      const p = humans.get(id);
      if (p) pool.set(id, p);
    }

  const { units, unitOf } = buildUnits(s);
  const spaceById = new Map<string, string>([
    ...s.workItems.map((w) => [w.id, w.spaceId] as const),
    ...s.pages.map((p) => [p.id, p.spaceId] as const),
  ]);
  const creators = new Map<string, string[]>();
  for (const e of s.edges)
    if (e.type === 'created') {
      const u = unitOf.get(e.targetId);
      if (u === e.targetId) creators.set(u, [...(creators.get(u) ?? []), e.personId]);
    }
  const mine = units.filter((u) =>
    teamsOfUnit(
      u,
      s,
      (id) => spaceById.get(id),
      (id) => creators.get(id) ?? [],
    ).includes(team.id),
  );
  const mineIds = new Set(mine.map((u) => u.id));

  let excludedEdges = 0;
  const edges: Scope['edges'] = [];
  for (const e of s.edges) {
    const unitId = unitOf.get(e.targetId);
    if (!unitId || !mineIds.has(unitId)) continue;
    if (!pool.has(e.personId)) {
      excludedEdges += 1;
      continue;
    }
    edges.push({ ...e, unitId });
  }
  return {
    team,
    members: team.memberIds.map((id) => humans.get(id)).filter((p): p is Person => !!p),
    pool,
    units: mine,
    allUnits: units,
    unitOf,
    edges,
    excludedEdges,
  };
}

/**
 * The pages a backup reads for a unit: those documenting one of its items, at most two (the
 * plan's "Read …" steps). Consent on the unit covers them too (D10).
 */
export function planDocs(s: Snapshot, unit: Pick<Unit, 'kind' | 'itemIds'>): Page[] {
  if (unit.kind === 'page') return [];
  return s.pages.filter((x) => x.documents.some((d) => unit.itemIds.includes(d))).slice(0, 2);
}
