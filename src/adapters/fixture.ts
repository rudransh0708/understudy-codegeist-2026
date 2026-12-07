// FixtureGraphSource: the Northwind fixture (tests/fixtures/northwind.graph.json) behind the
// same port as the live sources. Offsets resolve against the reference date at load time
// (resolveSnapshot), so "due in 9 days" stays true whenever it runs.
//
// It splits the data the way the live scan does: phase 1 carries items with their creator,
// assignee and reporter; phase 2 carries comments, edits, goal links and page links. Jira sets
// the reporter to the creator unless someone changes it, and the seed never did, so each Jira
// "created" edge also yields a "reported" edge, as a live scan would see it.
import {
  offsetToDate,
  resolveSnapshot,
  type GraphSnapshot,
  type ResolvedSnapshot,
} from '../engine/graph';
import {
  emptyLog,
  type Budget,
  type Details,
  type Discovery,
  type GraphSource,
  type ScanTarget,
} from '../engine/ports';
import type { Edge, Page, StatusCategory, WorkItem } from '../engine/types';

const PHASE1 = new Set(['created', 'assigned', 'reported']);

export class FixtureGraphSource implements GraphSource {
  readonly source = 'fixture' as const;
  private readonly data: ResolvedSnapshot;

  constructor(
    fixture: GraphSnapshot,
    private readonly reference: Date,
  ) {
    this.data = resolveSnapshot(fixture, reference);
  }

  get referenceDate(): string {
    return this.data.referenceDate;
  }

  private edges(): Edge[] {
    const d = this.data;
    const kind = new Map(d.items.map((i) => [i.id, i.kind]));
    return d.edges.flatMap((e) => {
      const edge: Edge = {
        type: e.type,
        personId: e.personId,
        targetId: e.itemId,
        at: e.at,
        source: 'fixture',
      };
      const jira = kind.get(e.itemId) === 'epic' || kind.get(e.itemId) === 'workItem';
      return e.type === 'created' && jira ? [edge, { ...edge, type: 'reported' as const }] : [edge];
    });
  }

  /** Open assigned items per person across the whole fixture, as the graph counts site-wide. */
  private workload(): Record<string, number> {
    const open = new Set(this.data.items.filter((i) => i.status !== 'done').map((i) => i.id));
    const out: Record<string, number> = {};
    for (const e of this.data.edges)
      if (e.type === 'assigned' && open.has(e.itemId)) out[e.personId] = (out[e.personId] ?? 0) + 1;
    return out;
  }

  async discover(target: ScanTarget): Promise<Discovery> {
    const d = this.data;
    const teamId =
      'teamId' in target
        ? target.teamId
        : d.teams.find((t) => t.spaceIds.includes(target.jiraSpaceId))?.id;
    if (!teamId || !d.teams.some((t) => t.id === teamId))
      throw new Error('No team is linked to this space in the sample data');
    const updated = new Map<string, string>();
    for (const e of d.edges) if ((updated.get(e.itemId) ?? '') < e.at) updated.set(e.itemId, e.at);

    const workItems: WorkItem[] = d.items
      .filter((i) => i.kind === 'epic' || i.kind === 'workItem')
      .map((i) => ({
        id: i.id,
        key: null,
        title: i.title,
        kind: i.kind as WorkItem['kind'],
        spaceId: i.spaceId ?? '',
        status: i.status as StatusCategory,
        priority: null,
        due: i.dueDate,
        parentId: i.parentId,
        links: d.links
          .filter((l) => l.fromId === i.id && l.type === 'relates')
          .map((l) => ({ type: 'relates' as const, targetId: l.toId })),
        goalIds: [],
        updated: updated.get(i.id) ?? null,
      }));
    const pages: Page[] = d.items
      .filter((i) => i.kind === 'page')
      .map((i) => ({
        id: i.id,
        title: i.title,
        spaceId: i.spaceId ?? '',
        documents: [],
        updated: updated.get(i.id) ?? null,
      }));
    return {
      teamId,
      teams: d.teams,
      people: d.people,
      spaces: d.spaces,
      workItems,
      pages,
      edges: this.edges().filter((e) => PHASE1.has(e.type)),
      workload: this.workload(),
      log: emptyLog(),
    };
  }

  async details(_discovery: Discovery, ids: readonly string[], budget: Budget): Promise<Details> {
    const d = this.data;
    // One "request" per id, so batching and resume behave as they do live.
    const done = ids.slice(0, budget.maxRequests);
    const want = new Set(done);
    const goals = d.items.filter((i) => i.kind === 'goal');
    const goalLinks: Record<string, string[]> = {};
    const documents: Record<string, string[]> = {};
    for (const l of d.links) {
      if (!want.has(l.fromId)) continue;
      if (l.type === 'contributesTo') (goalLinks[l.fromId] ??= []).push(l.toId);
      if (l.type === 'documents') (documents[l.fromId] ??= []).push(l.toId);
    }
    const linkedGoals = new Set(Object.values(goalLinks).flat());
    return {
      people: [],
      // Goal-owner edges come with the goals they own.
      edges: this.edges().filter(
        (e) => (!PHASE1.has(e.type) && want.has(e.targetId)) || linkedGoals.has(e.targetId),
      ),
      comments: d.comments
        .filter((c) => want.has(c.itemId))
        .map((c) => ({
          id: c.id,
          targetId: c.itemId,
          authorId: c.authorId,
          text: c.text,
          at: offsetToDate(c.atOffsetDays, this.reference),
          source: 'fixture' as const,
        })),
      goals: goals.filter((g) => linkedGoals.has(g.id)).map((g) => ({ id: g.id, name: g.title })),
      goalLinks,
      documents,
      done,
      log: { ...emptyLog(), requests: done.length },
    };
  }
}
