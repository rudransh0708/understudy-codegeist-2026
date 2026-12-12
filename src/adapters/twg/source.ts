// TwgGraphSource: the scan, graph first (D3). Curated queries only (D2), as the user (D1).
//
// Phase 1 (discover), one resolver call:
//   team (atlassianTeamsBySpace) → its spaces (spacesByAtlassianTeam) → every team linked to
//   those spaces and their members (atlassianTeamsBySpace, atlassianTeamMembers) → work items
//   with assignee and reporter (jiraSpaceWorkItems) → pages the members worked on
//   (atlassianUserWorkQuery, filtered to the team's Confluence spaces). Jira REST adds the
//   fields JiraWorkItem doesn't have: parent, priority, links, updated, creator.
// Phase 2 (details), batches of ≤ 90 requests / 12.5 s:
//   work item → comments (jiraWorkItemComments) and goals (jiraWorkItemGoals);
//   page → contributors (confluencePageContributors) and comments (REST: no curated query).
// Every REST call is a logged fallback with its reason; failed graph calls keep their support
// ids. People are human only if the graph says AtlassianUser; any other user type is an app.
import {
  addFallback,
  addSupplement,
  emptyLog,
  type Budget,
  type Details,
  type Discovery,
  type GraphSource,
  type ScanTarget,
  type SourceLog,
  workloadPerson,
} from '../../engine/ports';
import type {
  Edge,
  Goal,
  Page,
  Person,
  Space,
  StatusCategory,
  Team,
  WorkItem,
} from '../../engine/types';
import { linkedIssueKeys } from '../adf';
import { BudgetExhausted, classifyDiscovery, Meter } from '../meter';
import type { GoalCache } from './goal-cache';
import { mapRestPage, type RestGraphSource } from '../rest';
import { fetchAll, type GraphCall, type GraphNode } from './connection';
import { defaultPolicy, type CallPolicy } from './pacing';
import { ari, QUERIES, tail, type Query } from './queries';

const PHASE1_BUDGET: Budget = { maxRequests: 90, maxMs: 20_000 };
const STATUS: Record<string, StatusCategory> = {
  new: 'todo',
  indeterminate: 'in_progress',
  done: 'done',
};

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as GraphNode) : undefined);

/** Linked items fetched from other spaces, at most (one JQL page). */
const LINKED_ITEMS_MAX = 100;

/** A graph user node → Person. Only AtlassianUser is human. */
export function graphPerson(node: unknown): Person | undefined {
  const n = obj(node);
  const id = str(n?.id);
  if (!n || !id) return undefined;
  return {
    id: tail(id),
    name: str(n.name) ?? tail(id),
    accountType: n.__typename === 'AtlassianUser' ? 'atlassian' : 'app',
    teamIds: [],
  };
}

export interface TwgDeps {
  call: GraphCall;
  rest: RestGraphSource;
  cloudId: string;
  now?: () => number;
  /** How calls wait and retry (pacing.ts); tests pass one that never sleeps. */
  policy?: (onNoRoom: CallPolicy['onNoRoom']) => CallPolicy;
  /** Goal links looked up in the last 24 h (D14); none → every item is queried. */
  goalCache?: GoalCache;
}

/** Past this many team members, discovery lists pages per space, not per person (D12). */
export const PAGES_BY_PERSON_MAX = 15;

/** Graph pages of work items listed in discovery before a space counts as large (D12). */
export const LARGE_SPACE_PAGES = 12;

/** Per-page Confluence queries are spaced out instead of sent in a burst (rate limit, 8 Dec). */
export const PAGE_GAP_MS = 250;

export class TwgGraphSource implements GraphSource {
  readonly source = 'twg' as const;

  constructor(private readonly deps: TwgDeps) {}

  /** Discovery can't be resumed half-way, so a wait that doesn't fit fails the call there;
   *  in phase 2 it ends the batch and the rest runs in the next one (D1). */
  private readonly noRoom = new WeakMap<Meter, CallPolicy['onNoRoom']>();

  private async graph(
    q: Query,
    input: string,
    meter: Meter,
    log: SourceLog,
    minGapMs = 0,
    maxPages?: number,
    /**
     * A secondary input (goals, workload): its failures never make a scan degraded (D14).
     * 'resumable' (workload, D23): a wait that doesn't fit ends the batch like a core call, so
     * the count resumes in the next one instead of being given up.
     */
    secondary: boolean | 'resumable' = false,
  ) {
    // A secondary call retries only while the wait fits this call; then it gives up on that one
    // input instead of pausing the whole scan for it (D14).
    const onNoRoom = secondary === true ? 'fail' : (this.noRoom.get(meter) ?? 'split');
    const policy = (this.deps.policy ?? defaultPolicy)(onNoRoom);
    return fetchAll(
      this.deps.call,
      q,
      input,
      meter,
      secondary ? (log.secondaryFailedRequestIds ??= []) : log.failedRequestIds,
      policy,
      minGapMs,
      maxPages,
    );
  }

  async discover(target: ScanTarget): Promise<Discovery> {
    const meter = new Meter(PHASE1_BUDGET, this.deps.now);
    try {
      return await this.discoverWith(target, meter);
    } catch (err) {
      // Out of requests, asked to wait, or out of time: told apart, so a slow answer is
      // retried instead of being reported as "too much work" (live 11 Dec, PAY).
      throw classifyDiscovery(err, meter);
    }
  }

  private async discoverWith(target: ScanTarget, meter: Meter): Promise<Discovery> {
    const { cloudId, rest } = this.deps;
    // Discovery can't be resumed half-way: a wait that doesn't fit asks the UI to start again
    // after it; on the UI's last try, the call falls back to REST instead (degraded).
    this.noRoom.set(meter, target.lastTry ? 'fail' : 'wait');
    const log = emptyLog();
    const finish = (d: Omit<Discovery, 'log'>): Discovery => {
      log.requests = meter.requests;
      log.graphRequests = meter.graphRequests;
      log.durationMs = meter.elapsedMs;
      return { ...d, log };
    };
    // REST-only scan, with every graph reason kept in the log.
    const restOnly = async (reason: string): Promise<Discovery> => {
      const d = await rest.discover(target);
      addFallback(d.log, 'scan', reason);
      d.log.requests += meter.requests;
      d.log.graphRequests = (d.log.graphRequests ?? 0) + meter.graphRequests;
      d.log.failedRequestIds.push(...log.failedRequestIds);
      return d;
    };

    // 1. The team.
    let teamAri: string;
    let teamName = '';
    if ('teamId' in target) teamAri = target.teamId;
    else {
      const r = await this.graph(
        QUERIES.teamsBySpace,
        ari.jiraProject(cloudId, target.jiraSpaceId),
        meter,
        log,
      );
      if (!r.ok) return restOnly(`atlassianTeamsBySpace failed: ${r.error}`);
      const teams = r.nodes
        .filter((n) => n.__typename === 'AtlassianTeam' && n.id)
        .sort((a, b) => String(a.displayName).localeCompare(String(b.displayName)));
      if (!teams[0]) return restOnly(`no team is linked to ${target.jiraSpaceKey}`);
      teamAri = teams[0].id as string;
      teamName = str(teams[0].displayName) ?? '';
    }

    // 2. The team's spaces.
    const spaces: Space[] = [];
    const sr = await this.graph(QUERIES.spacesByTeam, teamAri, meter, log);
    if (sr.ok)
      for (const n of sr.nodes) {
        if (n.__typename === 'JiraSpace' && n.id)
          spaces.push({
            id: tail(n.id),
            key: str(n.jiraKey) ?? '',
            name: str(n.jiraName) ?? '',
            product: 'jira',
          });
        if (n.__typename === 'ConfluenceSpace' && n.id)
          spaces.push({
            id: tail(n.id),
            key: str(n.confluenceKey) ?? '',
            name: str(n.confluenceName) ?? '',
            product: 'confluence',
          });
      }
    else if ('jiraSpaceId' in target) {
      addFallback(
        log,
        'team spaces',
        `spacesByAtlassianTeam failed (${sr.error}); using this space only`,
      );
      spaces.push({
        id: target.jiraSpaceId,
        key: target.jiraSpaceKey,
        name: target.jiraSpaceKey,
        product: 'jira',
      });
    } else throw new Error(`spacesByAtlassianTeam failed: ${sr.error}`);

    // 3. Every team linked to those spaces, and their members.
    const teams = new Map<string, Team>([
      [teamAri, { id: teamAri, name: teamName, memberIds: [], spaceIds: spaces.map((s) => s.id) }],
    ]);
    for (const s of spaces) {
      const input =
        s.product === 'jira' ? ari.jiraProject(cloudId, s.id) : ari.confluenceSpace(cloudId, s.id);
      const r = await this.graph(QUERIES.teamsBySpace, input, meter, log);
      if (!r.ok) {
        addFallback(
          log,
          'neighbouring teams',
          `atlassianTeamsBySpace(${s.key}) failed: ${r.error}`,
        );
        continue;
      }
      for (const n of r.nodes) {
        if (n.__typename !== 'AtlassianTeam' || !n.id) continue;
        const t = teams.get(n.id) ?? {
          id: n.id,
          name: str(n.displayName) ?? '',
          memberIds: [],
          spaceIds: [],
        };
        if (n.id === teamAri && !t.name) t.name = str(n.displayName) ?? '';
        if (!t.spaceIds.includes(s.id)) t.spaceIds.push(s.id);
        teams.set(n.id, t);
      }
    }
    const people = new Map<string, Person>();
    for (const t of teams.values()) {
      const r = await this.graph(QUERIES.teamMembers, t.id, meter, log);
      if (!r.ok) {
        if (t.id === teamAri) return restOnly(`atlassianTeamMembers failed: ${r.error}`);
        addFallback(
          log,
          'neighbouring team members',
          `${t.name}: ${r.error}; their edges are not counted`,
        );
        continue;
      }
      for (const n of r.nodes) {
        const p = graphPerson(n);
        if (!p) continue;
        const known = people.get(p.id) ?? p;
        known.teamIds = [...new Set([...known.teamIds, t.id])];
        people.set(p.id, known);
        t.memberIds.push(p.id);
      }
    }
    const addPerson = (p: Person | undefined) => {
      if (p && !people.has(p.id)) people.set(p.id, p);
      return p;
    };

    // 4. Work items: graph for status, due, assignee, reporter; REST for what the graph lacks.
    const workItems: WorkItem[] = [];
    const edges: Edge[] = [];
    for (const s of spaces.filter((x) => x.product === 'jira')) {
      // A large space would spend the whole phase-1 call paging the graph 25 items at a time:
      // past LARGE_SPACE_PAGES pages, Jira REST (100 per page) lists the items instead (D12).
      const g = await this.graph(
        QUERIES.spaceWorkItems,
        ari.jiraProject(cloudId, s.id),
        meter,
        log,
        0,
        LARGE_SPACE_PAGES,
      );
      let r: Awaited<ReturnType<RestGraphSource['jiraItems']>>;
      try {
        r = await rest.jiraItems(s.key, s.id, meter);
      } catch (err) {
        if (err instanceof BudgetExhausted || !g.ok) throw err;
        addSupplement(
          log,
          'work item parent, priority, links, updated, creator',
          `Jira REST failed (${(err as Error).message}): items scored without them`,
        );
        r = { items: [], people: [], edges: [] };
      }
      r.people.forEach(addPerson);
      const restById = new Map(r.items.map((i) => [i.id, i]));
      if (!g.ok) {
        addFallback(
          log,
          'work items',
          g.overflow
            ? `large space: more than ${LARGE_SPACE_PAGES * 25} work items in ${s.key}, listed with Jira REST (100 per page) so the scan's first call fits its time limit`
            : `jiraSpaceWorkItems(${s.key}) failed: ${g.error}; Jira REST used`,
          r.items.length,
        );
        workItems.push(...r.items);
        edges.push(...r.edges);
        continue;
      }
      for (const n of g.nodes) {
        if (n.__typename !== 'JiraWorkItem' || !n.id) continue;
        const id = tail(n.id);
        const extra = restById.get(id);
        const created = str(n.createdAt) ?? '';
        const issueType = str(obj(n.issueType)?.name);
        workItems.push({
          id,
          key: str(n.key) ?? null,
          title: str(n.summary) ?? '',
          kind: issueType === 'Epic' || extra?.kind === 'epic' ? 'epic' : 'workItem',
          spaceId: s.id,
          status: STATUS[str(obj(obj(n.status)?.statusCategory)?.key) ?? ''] ?? 'todo',
          priority: extra?.priority ?? null,
          due: str(n.dueAt)?.slice(0, 10) ?? null,
          parentId: extra?.parentId ?? null,
          links: extra?.links ?? [],
          goalIds: [],
          updated: extra?.updated ?? null,
        });
        for (const [type, u] of [
          ['assigned', n.assignee],
          ['reported', n.reporter],
        ] as const) {
          const p = addPerson(graphPerson(u));
          if (p) edges.push({ type, personId: p.id, targetId: id, at: created, source: 'twg' });
        }
      }
      // Creator is not a JiraWorkItem field: take it from REST, for items the graph returned.
      const seen = new Set(workItems.map((w) => w.id));
      edges.push(...r.edges.filter((e) => e.type === 'created' && seen.has(e.targetId)));
      if (r.items.length)
        addSupplement(
          log,
          'work item parent, priority, links, updated, creator',
          'not fields of JiraWorkItem in the Teamwork Graph: Jira REST search',
          g.nodes.length,
        );
    }

    // 4b. Work items in other spaces that the team's items link to (one hop, outward links).
    // They are never ranked (not the team's units), but PICK walks issue links: someone who
    // works on a linked item elsewhere is close to the team's item (absence B: Mei, D10).
    const known = new Set(workItems.map((w) => w.id));
    const linked = [
      ...new Set(
        workItems.flatMap((w) => w.links.map((l) => l.targetId)).filter((id) => !known.has(id)),
      ),
    ]
      .sort()
      .slice(0, LINKED_ITEMS_MAX);
    if (linked.length) {
      try {
        const r = await rest.jiraItemsById(linked, meter);
        r.people.forEach(addPerson);
        // Their parents are not fetched: each linked item stands on its own.
        workItems.push(...r.items.map((w) => ({ ...w, parentId: null })));
        edges.push(...r.edges);
        addSupplement(
          log,
          'linked work items in other spaces',
          'no curated Teamwork Graph query fetches one work item by id: Jira REST search',
          r.items.length,
        );
      } catch (err) {
        if (err instanceof BudgetExhausted) throw err;
        addSupplement(
          log,
          'linked work items in other spaces',
          `Jira REST failed (${(err as Error).message}): links to other spaces are not walked`,
        );
      }
    }

    // 5. Pages the members worked on, in the team's Confluence spaces.
    const confluence = new Set(spaces.filter((s) => s.product === 'confluence').map((s) => s.id));
    const keyToId = new Map(workItems.filter((w) => w.key).map((w) => [w.key as string, w.id]));
    const pages = new Map<string, Page>();
    let pagesWithoutBody: string[] | undefined;
    const members = [...people.values()].filter(
      (p) => p.teamIds.length && p.accountType === 'atlassian',
    );
    if (confluence.size && members.length > PAGES_BY_PERSON_MAX) {
      // One graph query per person doesn't fit one call for a large team: list the spaces'
      // pages with Confluence REST instead (250 per request), logged (D12).
      addFallback(
        log,
        'pages',
        `large team: ${members.length} people, so pages are listed per space with Confluence REST instead of one graph query per person`,
      );
      pagesWithoutBody = await this.restPages(
        [...confluence],
        keyToId,
        pages,
        edges,
        meter,
        log,
        true,
      );
    } else if (confluence.size) {
      let failures = 0;
      for (const p of members) {
        const r = await this.graph(QUERIES.userWork, ari.user(p.id), meter, log);
        if (!r.ok) {
          failures += 1;
          addFallback(log, 'pages', `atlassianUserWorkQuery failed: ${r.error}`);
          continue;
        }
        for (const n of r.nodes) {
          if (n.__typename !== 'ConfluencePage' || !n.id) continue;
          const spaceId = tail(str(obj(n.space)?.id) ?? '');
          const id = str(n.pageId) ?? tail(n.id);
          if (!confluence.has(spaceId) || pages.has(id)) continue;
          const body = str(obj(obj(n.content)?.atlasDocFormat)?.value) ?? '';
          pages.set(id, {
            id,
            title: str(n.title) ?? id,
            spaceId,
            documents: linkedIssueKeys(body)
              .map((k) => keyToId.get(k))
              .filter((x): x is string => !!x),
            updated: str(n.lastUpdatedAt) ?? null,
          });
          const author = addPerson(graphPerson(n.author));
          const owner = addPerson(graphPerson(n.owner));
          if (author)
            edges.push({
              type: 'created',
              personId: author.id,
              targetId: id,
              at: str(n.createdAt) ?? '',
              source: 'twg',
            });
          if (owner && owner.id !== author?.id)
            edges.push({
              type: 'owns',
              personId: owner.id,
              targetId: id,
              at: str(n.lastUpdatedAt) ?? '',
              source: 'twg',
            });
        }
      }
      if (failures && !pages.size)
        await this.restPages([...confluence], keyToId, pages, edges, meter, log);
    }

    // 6. Workload (D23): each member's open assigned items, site-wide, counted in phase 2 (one
    // resumable id per person), so a count never has to fit phase 1's budget.
    const workloadPeople = [...people.values()]
      .filter((p) => p.teamIds.length && p.accountType === 'atlassian')
      .map((p) => p.id);

    return finish({
      teamId: teamAri,
      teams: [...teams.values()],
      people: [...people.values()],
      spaces,
      workItems,
      pages: [...pages.values()],
      edges,
      workloadPeople,
      ...(pagesWithoutBody?.length && { pagesWithoutBody }),
    });
  }

  /** Pages from Confluence REST when the graph gave none (needs the Confluence scopes). */
  private async restPages(
    spaceIds: string[],
    keyToId: Map<string, string>,
    pages: Map<string, Page>,
    edges: Edge[],
    meter: Meter,
    log: SourceLog,
    /** List only: bodies (and so their links) are read in phase 2. */
    light = false,
  ): Promise<string[]> {
    const withoutBody: string[] = [];
    for (const spaceId of spaceIds) {
      try {
        for (const p of await this.deps.rest.spacePages(spaceId, meter)) {
          const mapped = mapRestPage(light ? p : await this.deps.rest.page(p.id, meter), keyToId);
          pages.set(mapped.page.id, mapped.page);
          edges.push(...mapped.edges);
          if (light) withoutBody.push(mapped.page.id);
        }
        if (!light)
          addFallback(log, 'pages', 'graph page discovery failed: Confluence REST', pages.size);
      } catch (err) {
        if (err instanceof BudgetExhausted) throw err;
        addFallback(
          log,
          'pages',
          `no pages: Confluence REST failed too (${(err as Error).message})`,
        );
      }
    }
    return withoutBody;
  }

  async details(discovery: Discovery, ids: readonly string[], budget: Budget): Promise<Details> {
    // A discovery that fell back to REST-only has REST ids and an approximated team.
    if (discovery.teamId.startsWith('rest:')) return this.deps.rest.details(discovery, ids, budget);
    const meter = new Meter(budget, this.deps.now);
    const log = emptyLog();
    const out: Details = {
      people: [],
      edges: [],
      comments: [],
      goals: [],
      goalLinks: {},
      documents: {},
      done: [],
      log,
    };
    const items = new Set(discovery.workItems.map((w) => w.id));
    const pages = new Map(discovery.pages.map((p) => [p.id, p]));
    const authorOf = new Map(
      discovery.edges
        .filter((e) => e.type === 'created' && pages.has(e.targetId))
        .map((e) => [e.targetId, e.personId]),
    );
    const goals = new Map<string, string>();
    const withoutBody = new Set(discovery.pagesWithoutBody);
    const keyToId = new Map(
      discovery.workItems.filter((w) => w.key).map((w) => [w.key as string, w.id]),
    );
    try {
      for (const id of ids) {
        // An id needs at most ~4 requests; never start one that can't finish.
        if (!meter.fits(4)) break;
        const person = workloadPerson(id);
        if (person) await this.workloadOf(person, out, meter, log);
        else if (items.has(id)) await this.itemDetails(id, out, meter, log, goals);
        else if (pages.has(id))
          await this.pageDetails(id, pages.get(id) as Page, authorOf.get(id), out, meter, log);
        if (pages.has(id) && withoutBody.has(id)) {
          const full = await this.deps.rest.page(id, meter);
          const docs = mapRestPage(full, keyToId).page.documents;
          if (docs.length) out.documents[id] = docs;
        }
        out.done.push(id);
      }
    } catch (err) {
      if (!(err instanceof BudgetExhausted)) throw err;
    }
    out.goals = [...goals].map(([id, name]) => ({ id, name }));
    log.requests = meter.requests;
    log.graphRequests = meter.graphRequests;
    log.durationMs = meter.elapsedMs;
    if (meter.waitMs) log.waitMs = meter.waitMs;
    return out;
  }

  /**
   * One person's open assigned items, site-wide (R3, D10, D23). A secondary input: a wait the
   * server asks for ends the batch (the id stays pending and resumes); a count that still fails
   * after its retries is "open items unknown", never the scanned spaces' count.
   */
  private async workloadOf(personId: string, out: Details, meter: Meter, log: SourceLog) {
    const r = await this.graph(
      QUERIES.userAssigned,
      ari.user(personId),
      meter,
      log,
      0,
      undefined,
      'resumable',
    );
    if (!r.ok) {
      (out.workloadUnknown ??= []).push(personId);
      addFallback(
        log,
        'workload',
        `atlassianUserAssignedJiraWorkItems failed: ${r.error}; open items unknown`,
      );
      return;
    }
    (out.workload ??= {})[personId] = r.nodes.filter(
      (n) =>
        n.__typename === 'JiraWorkItem' &&
        STATUS[str(obj(obj(n.status)?.statusCategory)?.key) ?? ''] !== 'done',
    ).length;
  }

  private async itemDetails(
    id: string,
    out: Details,
    meter: Meter,
    log: SourceLog,
    goals: Map<string, string>,
  ) {
    const { cloudId, rest } = this.deps;
    const c = await this.graph(QUERIES.workItemComments, ari.issue(cloudId, id), meter, log);
    if (c.ok)
      for (const n of c.nodes) {
        const p = graphPerson(n.author);
        if (!p || !n.id) continue;
        out.people.push(p);
        const at = str(n.createdAt) ?? '';
        out.comments.push({
          id: tail(n.id),
          targetId: id,
          authorId: p.id,
          text: str(n.content) ?? '',
          at,
          source: 'twg',
        });
        out.edges.push({ type: 'commented', personId: p.id, targetId: id, at, source: 'twg' });
      }
    else {
      const r = await rest.issueComments(id, meter);
      out.people.push(...r.people);
      out.comments.push(...r.comments);
      out.edges.push(...r.edges);
      addFallback(log, 'comments', `jiraWorkItemComments failed: ${c.error}; Jira REST used`);
    }
    // Goals are secondary (D14): cached for 24 h; a lookup that still fails after its retries
    // leaves the item's goals unknown, and the job reuses the last good scan's.
    const link = (found: Goal[]) => {
      if (found.length) out.goalLinks[id] = found.map((x) => x.id);
      for (const x of found) goals.set(x.id, x.name);
    };
    const cached = await this.deps.goalCache?.get(id);
    if (cached) return link(cached);
    const g = await this.graph(
      QUERIES.workItemGoals,
      ari.issue(cloudId, id),
      meter,
      log,
      0,
      undefined,
      true,
    );
    if (g.ok) {
      const found = g.nodes
        .filter((n) => n.__typename === 'AtlassianGoal' && n.id)
        .map((n) => ({ id: n.id as string, name: str(n.name) ?? (n.id as string) }));
      link(found);
      await this.deps.goalCache?.set(id, found);
    } else {
      (out.goalsUnknown ??= []).push(id);
      addFallback(log, 'goals', `jiraWorkItemGoals failed: ${g.error}; goals not refreshed`);
    }
  }

  private async pageDetails(
    id: string,
    page: Page,
    authorId: string | undefined,
    out: Details,
    meter: Meter,
    log: SourceLog,
  ) {
    const { cloudId, rest } = this.deps;
    const c = await this.graph(
      QUERIES.pageContributors,
      ari.page(cloudId, id),
      meter,
      log,
      PAGE_GAP_MS,
    );
    if (c.ok)
      for (const n of c.nodes) {
        const p = graphPerson(n);
        // The creator is already counted as creator; contributors adds the editors.
        if (p) out.people.push(p);
        if (p && p.id !== authorId)
          out.edges.push({
            type: 'edited',
            personId: p.id,
            targetId: id,
            at: page.updated ?? '',
            source: 'twg',
          });
      }
    else addFallback(log, 'page editors', `confluencePageContributors failed: ${c.error}`);
    try {
      const r = await rest.pageComments(id, meter);
      out.comments.push(...r.comments);
      out.edges.push(...r.edges);
      addSupplement(
        log,
        'page comments',
        'no curated query returns Confluence comments: Confluence REST',
      );
    } catch (err) {
      if (err instanceof BudgetExhausted) throw err;
      addSupplement(log, 'page comments', `unavailable: ${(err as Error).message}`);
    }
  }
}
