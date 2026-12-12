// Turns the spec into tests/fixtures/northwind.graph.json: a GraphSnapshot, the same shape the
// GraphSource port returns. Deterministic: ids come from spec ids, order follows the spec, and
// every date is a day offset (no wall-clock time). Content is authored "within a few days", so
// edges get fixed small offsets that carry no meaning for scoring.
import type { GraphEdge, GraphItem, GraphSnapshot } from '../../src/engine/graph';
import { parseOffset, spaceOf, type Comment, type Spec } from './spec';

const AT = { created: -3, assigned: -3, edited: -2, commented: -1 } as const;

/**
 * Fixture ids for a spec. People keep the `nw:person:` prefix in every spec: Orbit's team is the
 * same 6 accounts, so its fixture merges with Northwind's into one site (mergeFixtures).
 */
export const idsFor = (prefix: string) => ({
  person: (k: string) => `nw:person:${k}`,
  team: (k: string) => `${prefix}:team:${k}`,
  space: (k: string) => `${prefix}:space:${k}`,
  item: (k: string) => `${prefix}:item:${k}`,
});
export const ids = idsFor('nw');

export function buildFixture(spec: Spec, prefix = 'nw'): GraphSnapshot {
  const ids = idsFor(prefix);
  // A Confluence space may share its key with a Jira project (Orbit: ORB and ORB).
  const jiraKeys = new Set(spec.spaces.jira.map((s) => s.key));
  const wikiId = (k: string) => ids.space(jiraKeys.has(k) ? `${k}-wiki` : k);
  const spaceIdsOf = (k: string) => [
    ...(jiraKeys.has(k) ? [ids.space(k)] : []),
    ...(spec.spaces.confluence.some((s) => s.key === k) ? [wikiId(k)] : []),
  ];
  const items: GraphItem[] = [];
  const edges: GraphEdge[] = [];
  const comments: GraphSnapshot['comments'] = [];
  const edge = (type: GraphEdge['type'], person: string, item: string) =>
    edges.push({
      type,
      personId: ids.person(person),
      itemId: ids.item(item),
      atOffsetDays: type === 'owns' ? AT.created : AT[type],
    });
  const addComments = (item: string, list: Comment[] = []) =>
    list.forEach((c, n) => {
      edge('commented', c.author, item);
      comments.push({
        id: `${prefix}:comment:${item}:${n + 1}`,
        itemId: ids.item(item),
        authorId: ids.person(c.author),
        text: c.text,
        atOffsetDays: AT.commented,
      });
    });

  for (const e of spec.epics) {
    items.push({
      id: ids.item(e.id),
      kind: 'epic',
      title: e.title,
      spaceId: ids.space(e.space),
      parentId: null,
      status: e.status,
      dueOffsetDays: e.due === undefined ? null : parseOffset(e.due),
    });
    edge('created', e.creator, e.id);
    if (e.assignee) edge('assigned', e.assignee, e.id);
    addComments(e.id, e.comments);
  }
  for (const i of spec.items) {
    const space = spaceOf(spec, i);
    items.push({
      id: ids.item(i.id),
      kind: 'workItem',
      title: i.title,
      spaceId: ids.space(space),
      parentId: i.epic ? ids.item(i.epic) : null,
      status: i.status,
      dueOffsetDays: null,
    });
    edge('created', i.creator, i.id);
    if (i.assignee) edge('assigned', i.assignee, i.id);
    addComments(i.id, i.comments);
  }
  const wiki = spec.spaces.confluence[0]?.key ?? 'NWP';
  for (const p of spec.pages) {
    items.push({
      id: ids.item(p.id),
      kind: 'page',
      title: p.title,
      spaceId: wikiId(wiki),
      parentId: null,
      status: 'in_progress',
      dueOffsetDays: null,
    });
    edge('created', p.creator, p.id);
    p.editors.forEach((k) => edge('edited', k, p.id));
    addComments(p.id, p.comments);
  }
  const g = spec.goal;
  items.push({
    id: ids.item(g.id),
    kind: 'goal',
    title: g.name,
    spaceId: null,
    parentId: null,
    status: 'in_progress',
    dueOffsetDays: null,
  });
  edge('owns', g.owner, g.id);

  return {
    version: 1,
    source: 'fixture',
    people: spec.people.map((p) => ({
      id: ids.person(p.key),
      name: p.name,
      accountType: 'atlassian',
      teamIds: [ids.team(p.team)],
    })),
    teams: spec.teams.map((t) => ({
      id: ids.team(t.key),
      name: t.name,
      memberIds: spec.people.filter((p) => p.team === t.key).map((p) => ids.person(p.key)),
      spaceIds: t.spaces.flatMap(spaceIdsOf),
    })),
    spaces: [
      ...spec.spaces.jira.map((s) => ({
        id: ids.space(s.key),
        key: s.key,
        name: s.name,
        product: 'jira' as const,
      })),
      ...spec.spaces.confluence.map((s) => ({
        id: wikiId(s.key),
        key: s.key,
        name: s.name,
        product: 'confluence' as const,
      })),
    ],
    items,
    edges,
    links: [
      ...spec.epics.flatMap((e) =>
        (e.links ?? []).map((l) => ({
          type: 'relates' as const,
          fromId: ids.item(e.id),
          toId: ids.item(l.to),
        })),
      ),
      ...g.linkedEpics.map((e) => ({
        type: 'contributesTo' as const,
        fromId: ids.item(e),
        toId: ids.item(g.id),
      })),
      ...spec.pages
        .filter((p) => p.relatesTo)
        .map((p) => ({
          type: 'documents' as const,
          fromId: ids.item(p.id),
          toId: ids.item(p.relatesTo ?? ''),
        })),
    ],
    comments,
    decisions: spec.decisions.map((d) => ({
      id: `${prefix}:decision:${d.id}`,
      itemId: ids.item(d.item),
      sourceId: ids.item(d.page ?? d.workItem ?? d.item),
      authorId: ids.person(d.author),
      what: d.what,
      why: d.why,
    })),
  };
}

/** Two fixtures as one site: people merged by id (team memberships combined), the rest joined. */
export function mergeFixtures(a: GraphSnapshot, b: GraphSnapshot): GraphSnapshot {
  const people = new Map(a.people.map((p) => [p.id, { ...p, teamIds: [...p.teamIds] }]));
  for (const p of b.people) {
    const had = people.get(p.id);
    if (had) had.teamIds = [...new Set([...had.teamIds, ...p.teamIds])];
    else people.set(p.id, { ...p, teamIds: [...p.teamIds] });
  }
  return {
    ...a,
    people: [...people.values()],
    teams: [...a.teams, ...b.teams],
    spaces: [...a.spaces, ...b.spaces],
    items: [...a.items, ...b.items],
    edges: [...a.edges, ...b.edges],
    links: [...a.links, ...b.links],
    comments: [...a.comments, ...b.comments],
    decisions: [...a.decisions, ...b.decisions],
  };
}
