// Synthetic orgs for the judge-site matrix (Step 5 Part A): none of them is Northwind, so they
// show the engine isn't tuned to the seed. Orbit Mobile is designed by hand with its expected
// answers written down first (ORBIT_EXPECTED); generateOrg builds sites of any size from a
// seed, deterministically (tiny, empty, Jira-only, large).
import type {
  GraphComment,
  GraphEdge,
  GraphItem,
  GraphLink,
  GraphPerson,
  GraphSnapshot,
  GraphSpace,
  GraphTeam,
  ItemStatus,
} from '../../src/engine/graph';

/** Collects a fixture; `touch` adds an edge, and a comment edge also gets its text. */
export class Org {
  people: GraphPerson[] = [];
  teams: GraphTeam[] = [];
  spaces: GraphSpace[] = [];
  items: GraphItem[] = [];
  edges: GraphEdge[] = [];
  links: GraphLink[] = [];
  comments: GraphComment[] = [];

  item(id: string, over: Partial<GraphItem> & Pick<GraphItem, 'title' | 'spaceId'>) {
    this.items.push({
      id,
      kind: 'epic',
      parentId: null,
      status: 'in_progress',
      dueOffsetDays: null,
      ...over,
    });
    return id;
  }

  touch(type: GraphEdge['type'], personId: string, itemId: string, atOffsetDays = -2) {
    this.edges.push({ type, personId, itemId, atOffsetDays });
    if (type === 'commented')
      this.comments.push({
        id: `${itemId}:c${this.comments.length + 1}`,
        itemId,
        authorId: personId,
        text: `Note on ${itemId.split(':').pop()} from ${personId.split(':').pop()}.`,
        atOffsetDays,
      });
  }

  /** Created and assigned by `owner`, with `edits` edits and `comments` comments. */
  own(owner: string, itemId: string, edits = 1, comments = 1, at = -2) {
    this.touch('created', owner, itemId, at - 10);
    this.touch('assigned', owner, itemId, at - 9);
    for (let i = 0; i < edits; i++) this.touch('edited', owner, itemId, at - i);
    for (let i = 0; i < comments; i++) this.touch('commented', owner, itemId, at - i);
  }

  snapshot(): GraphSnapshot {
    return {
      version: 1,
      source: 'fixture',
      people: this.people,
      teams: this.teams,
      spaces: this.spaces,
      items: this.items,
      edges: this.edges,
      links: this.links,
      comments: this.comments,
      decisions: [],
    };
  }
}

const o = (k: string) => `orb:person:${k}`;
const oi = (k: string) => `orb:item:${k}`;

/**
 * Orbit Mobile: a mobile-app company (iOS/Android team + an API team, a CI bot), nothing like
 * Northwind's payments domain. Each expectation below was written from the design, before the
 * engine ran on it (never tuned to the output).
 */
export const ORBIT_EXPECTED = {
  team: 'orb:team:mobile',
  /** Offline sync: goal-linked, due in 6 days, only Kenji knows it. */
  top1: oi('offline-sync'),
  /** Fragile (high or medium): the two single-knower live items. */
  fragile: [oi('offline-sync'), oi('crash-android15')],
  /** Shared by two or more people: low. */
  low: [oi('push-notifications'), oi('accessibility-audit')],
  /** Done work is never ranked. */
  notRanked: [oi('dark-mode')],
  /** The CI bot has more edges than anyone on the release pipeline; it is never a knower. */
  bot: o('orbit-ci'),
  /** One absence (Kenji) stalls critical work. */
  r6: 1,
  /** Offline sync's understudy: Zainab, from the API team, built the conflict API it depends
   *  on and works on its sub-tasks. */
  understudy: { unit: oi('offline-sync'), person: o('zainab') },
};

export function orbitMobile(): GraphSnapshot {
  const g = new Org();
  const person = (k: string, name: string, team: string) =>
    g.people.push({ id: o(k), name, accountType: 'atlassian', teamIds: [team] });
  const MOBILE = 'orb:team:mobile';
  const API = 'orb:team:api';
  person('kenji', 'Kenji Sato', MOBILE);
  person('ana', 'Ana Costa', MOBILE);
  person('diego', 'Diego Ruiz', MOBILE);
  person('meiling', 'Mei-Ling Chen', MOBILE);
  person('tomas', 'Tomás Novak', MOBILE);
  person('zainab', 'Zainab Okafor', API);
  person('felix', 'Felix Berg', API);
  person('ines', 'Inês Lima', API);
  g.people.push({ id: o('orbit-ci'), name: 'Orbit CI', accountType: 'app', teamIds: [] });
  g.spaces.push(
    { id: 'orb:space:ORB', key: 'ORB', name: 'Orbit Mobile', product: 'jira' },
    { id: 'orb:space:API', key: 'API', name: 'Orbit API', product: 'jira' },
    { id: 'orb:space:ORBD', key: 'ORBD', name: 'Orbit Docs', product: 'confluence' },
  );
  g.teams.push(
    {
      id: MOBILE,
      name: 'Orbit Mobile Apps',
      memberIds: ['kenji', 'ana', 'diego', 'meiling', 'tomas'].map(o),
      spaceIds: ['orb:space:ORB', 'orb:space:ORBD'],
    },
    {
      id: API,
      name: 'Orbit API',
      memberIds: ['zainab', 'felix', 'ines'].map(o),
      spaceIds: ['orb:space:API', 'orb:space:ORBD'],
    },
  );
  const ORB = 'orb:space:ORB';
  g.item(oi('goal-v5'), { kind: 'goal', title: 'Ship Orbit 5.0', spaceId: null });

  // 1. Offline sync: Kenji alone, due in 6 days, contributes to the 5.0 goal.
  const sync = g.item(oi('offline-sync'), {
    title: 'Offline sync engine',
    spaceId: ORB,
    dueOffsetDays: 6,
  });
  g.own(o('kenji'), sync, 3, 4);
  g.links.push({ type: 'contributesTo', fromId: sync, toId: oi('goal-v5') });
  for (const [k, title, status] of [
    ['os-1', 'Conflict detection on device', 'in_progress'],
    ['os-2', 'Delta upload queue', 'todo'],
    ['os-3', 'Sync status indicator', 'todo'],
  ] as const) {
    const id = g.item(oi(k), { kind: 'workItem', title, spaceId: ORB, parentId: sync, status });
    g.own(o('kenji'), id, 2, 2);
  }
  // Zainab reviews the device side of the conflict protocol.
  g.touch('commented', o('zainab'), oi('os-1'), -3);
  g.touch('commented', o('zainab'), oi('os-1'), -1);
  g.touch('edited', o('zainab'), oi('os-2'), -2);

  // 2. Push notifications: Ana and Diego, evenly.
  const push = g.item(oi('push-notifications'), {
    title: 'Push notification service',
    spaceId: ORB,
    dueOffsetDays: 30,
  });
  g.own(o('ana'), push, 2, 2);
  g.touch('edited', o('diego'), push, -1);
  g.touch('commented', o('diego'), push, -1);
  g.touch('commented', o('diego'), push, -2);
  for (const [k, title, who] of [
    ['pn-1', 'APNs token refresh', 'ana'],
    ['pn-2', 'FCM topic subscriptions', 'diego'],
    ['pn-3', 'Quiet hours', 'diego'],
  ] as const) {
    const id = g.item(oi(k), { kind: 'workItem', title, spaceId: ORB, parentId: push });
    g.own(o(who), id, 1, 1);
    g.touch('commented', o(who === 'ana' ? 'diego' : 'ana'), id, -1);
  }

  // 3. Release pipeline: Kenji mostly, Ana some; the CI bot edits everything (excluded).
  const rel = g.item(oi('release-pipeline'), { title: 'App Store release pipeline', spaceId: ORB });
  g.own(o('kenji'), rel, 2, 2);
  g.touch('commented', o('ana'), rel, -2);
  for (const [k, title] of [
    ['rp-1', 'Fastlane match certificates'],
    ['rp-2', 'Staged rollout to 5%'],
  ] as const) {
    const id = g.item(oi(k), { kind: 'workItem', title, spaceId: ORB, parentId: rel });
    g.own(o('kenji'), id, 1, 1);
    g.touch('edited', o('ana'), id, -1);
  }
  for (let i = 0; i < 12; i++) g.touch('edited', o('orbit-ci'), rel, -i);
  for (let i = 0; i < 8; i++) g.touch('commented', o('orbit-ci'), oi('rp-1'), -i);

  // 4. A crash fix only Mei-Ling knows, due in 3 days.
  const crash = g.item(oi('crash-android15'), {
    kind: 'workItem',
    title: 'Crash on Android 15 cold start',
    spaceId: ORB,
    dueOffsetDays: 3,
  });
  g.own(o('meiling'), crash, 2, 3);

  // 5. Done work: never ranked.
  const dark = g.item(oi('dark-mode'), { title: 'Dark mode', spaceId: ORB, status: 'done' });
  g.own(o('tomas'), dark, 2, 2, -40);

  // 6. Accessibility audit: three people.
  const a11y = g.item(oi('accessibility-audit'), {
    title: 'Accessibility audit',
    spaceId: ORB,
    dueOffsetDays: 45,
    status: 'todo',
  });
  g.own(o('tomas'), a11y, 1, 1);
  g.touch('edited', o('meiling'), a11y, -1);
  g.touch('commented', o('meiling'), a11y, -1);
  g.touch('edited', o('ana'), a11y, -2);
  g.touch('commented', o('ana'), a11y, -2);

  // Docs.
  const design = g.item(oi('offline-sync-design'), {
    kind: 'page',
    title: 'Offline sync design',
    spaceId: 'orb:space:ORBD',
  });
  g.touch('created', o('kenji'), design, -20);
  g.touch('edited', o('kenji'), design, -4);
  g.links.push({ type: 'documents', fromId: design, toId: sync });
  const checklist = g.item(oi('release-checklist'), {
    kind: 'page',
    title: 'Release checklist',
    spaceId: 'orb:space:ORBD',
  });
  g.touch('created', o('ana'), checklist, -15);
  g.touch('edited', o('kenji'), checklist, -3);
  g.links.push({ type: 'documents', fromId: checklist, toId: rel });

  // API team: the conflict API offline sync depends on (Zainab), and a shared rate limiter.
  const conflict = g.item(oi('conflict-api'), {
    title: 'Conflict resolution API',
    spaceId: 'orb:space:API',
    dueOffsetDays: 20,
  });
  g.own(o('zainab'), conflict, 2, 2);
  g.touch('commented', o('felix'), conflict, -1);
  g.links.push({ type: 'relates', fromId: sync, toId: conflict });
  const limiter = g.item(oi('rate-limiter'), {
    title: 'API rate limiter',
    spaceId: 'orb:space:API',
  });
  g.own(o('felix'), limiter, 1, 1);
  g.touch('edited', o('ines'), limiter, -1);
  g.touch('commented', o('ines'), limiter, -1);
  return g.snapshot();
}

/** A tiny deterministic PRNG, so a "random" org is the same on every run. */
function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export interface OrgShape {
  people: number;
  epics: number;
  childrenPerEpic: number;
  standalone: number;
  pages: number;
  /** A Confluence space linked to the team (false: a Jira-only site). */
  confluence: boolean;
  seed?: number;
}

export const GEN_TEAM = 'gen:team:t';

/** An org of any size: each epic has an owner and 0–3 helpers, children go to them. */
export function generateOrg(shape: OrgShape): GraphSnapshot {
  const g = new Org();
  const r = rng(shape.seed ?? 42);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)] as T;
  const ids = Array.from({ length: shape.people }, (_, i) => `gen:person:p${i}`);
  ids.forEach((id, i) =>
    g.people.push({ id, name: `Person ${i + 1}`, accountType: 'atlassian', teamIds: [GEN_TEAM] }),
  );
  g.spaces.push({ id: 'gen:space:GEN', key: 'GEN', name: 'Generated', product: 'jira' });
  if (shape.confluence)
    g.spaces.push({
      id: 'gen:space:GENW',
      key: 'GENW',
      name: 'Generated docs',
      product: 'confluence',
    });
  g.teams.push({
    id: GEN_TEAM,
    name: 'Generated team',
    memberIds: ids,
    spaceIds: ['gen:space:GEN', ...(shape.confluence ? ['gen:space:GENW'] : [])],
  });
  if (!ids.length) return g.snapshot();
  const epics: string[] = [];
  for (let e = 0; e < shape.epics; e++) {
    const epic = g.item(`gen:item:e${e}`, {
      title: `Epic ${e + 1}`,
      spaceId: 'gen:space:GEN',
      dueOffsetDays: r() < 0.3 ? Math.floor(r() * 40) : null,
      status: r() < 0.1 ? 'done' : 'in_progress',
    });
    epics.push(epic);
    const owner = pick(ids);
    const helpers = Array.from({ length: Math.floor(r() * 4) }, () => pick(ids));
    g.own(owner, epic, 1, 1);
    for (const h of helpers) g.touch('commented', h, epic, -1);
    for (let c = 0; c < shape.childrenPerEpic; c++) {
      const status: ItemStatus = pick(['todo', 'in_progress', 'done'] as const);
      const child = g.item(`gen:item:e${e}c${c}`, {
        kind: 'workItem',
        title: `Task ${e + 1}.${c + 1}`,
        spaceId: 'gen:space:GEN',
        parentId: epic,
        status,
      });
      g.own(helpers.length && r() < 0.4 ? pick(helpers) : owner, child, 1, 1);
    }
  }
  for (let s = 0; s < shape.standalone; s++) {
    const id = g.item(`gen:item:s${s}`, {
      kind: 'workItem',
      title: `Standalone task ${s + 1}`,
      spaceId: 'gen:space:GEN',
      dueOffsetDays: r() < 0.3 ? Math.floor(r() * 20) : null,
    });
    g.own(pick(ids), id, 1, 1);
  }
  if (shape.confluence)
    for (let p = 0; p < shape.pages && epics.length; p++) {
      const id = g.item(`gen:item:page${p}`, {
        kind: 'page',
        title: `Design note ${p + 1}`,
        spaceId: 'gen:space:GENW',
      });
      g.touch('created', pick(ids), id, -10);
      g.links.push({ type: 'documents', fromId: id, toId: pick(epics) });
    }
  return g.snapshot();
}

/** The judge-site shapes (Step 5 Part A.4). */
export const SITES = {
  empty: { people: 2, epics: 0, childrenPerEpic: 0, standalone: 0, pages: 0, confluence: true },
  tiny: { people: 2, epics: 3, childrenPerEpic: 2, standalone: 2, pages: 1, confluence: true },
  jiraOnly: { people: 6, epics: 8, childrenPerEpic: 3, standalone: 4, pages: 0, confluence: false },
  large: {
    people: 60,
    epics: 200,
    childrenPerEpic: 10,
    standalone: 60,
    pages: 120,
    confluence: true,
  },
} satisfies Record<string, OrgShape>;
