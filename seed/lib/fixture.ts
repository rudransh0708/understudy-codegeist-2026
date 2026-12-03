// Turns the spec into tests/fixtures/northwind.graph.json: a GraphSnapshot, the same shape the
// GraphSource port returns. Deterministic: ids come from spec ids, order follows the spec, and
// every date is a day offset (no wall-clock time). Content is authored "within a few days", so
// edges get fixed small offsets that carry no meaning for scoring.
import type { GraphEdge, GraphItem, GraphSnapshot } from '../../src/engine/graph';
import { parseOffset, type Comment, type Spec } from './spec';

const AT = { created: -3, assigned: -3, edited: -2, commented: -1 } as const;

export const ids = {
  person: (k: string) => `nw:person:${k}`,
  team: (k: string) => `nw:team:${k}`,
  space: (k: string) => `nw:space:${k}`,
  item: (k: string) => `nw:item:${k}`,
};

export function buildFixture(spec: Spec): GraphSnapshot {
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
        id: `nw:comment:${item}:${n + 1}`,
        itemId: ids.item(item),
        authorId: ids.person(c.author),
        text: c.text,
        atOffsetDays: AT.commented,
      });
    });

  const epicSpace = new Map(spec.epics.map((e) => [e.id, e.space]));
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
    edge('assigned', e.assignee, e.id);
    addComments(e.id, e.comments);
  }
  for (const i of spec.items) {
    // Standalone tasks live in PAY (they are Ali's overload backlog).
    const space = i.epic ? epicSpace.get(i.epic) : 'PAY';
    items.push({
      id: ids.item(i.id),
      kind: 'workItem',
      title: i.title,
      spaceId: space ? ids.space(space) : null,
      parentId: i.epic ? ids.item(i.epic) : null,
      status: i.status,
      dueOffsetDays: null,
    });
    edge('created', i.creator, i.id);
    edge('assigned', i.assignee, i.id);
    addComments(i.id, i.comments);
  }
  const wiki = spec.spaces.confluence[0]?.key ?? 'NWP';
  for (const p of spec.pages) {
    items.push({
      id: ids.item(p.id),
      kind: 'page',
      title: p.title,
      spaceId: ids.space(wiki),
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
      spaceIds: t.spaces.map(ids.space),
    })),
    spaces: [
      ...spec.spaces.jira.map((s) => ({
        id: ids.space(s.key),
        key: s.key,
        name: s.name,
        product: 'jira' as const,
      })),
      ...spec.spaces.confluence.map((s) => ({
        id: ids.space(s.key),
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
      id: `nw:decision:${d.id}`,
      itemId: ids.item(d.item),
      sourceId: ids.item(d.page ?? d.workItem ?? d.item),
      authorId: ids.person(d.author),
      what: d.what,
      why: d.why,
    })),
  };
}
