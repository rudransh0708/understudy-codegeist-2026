// RestGraphSource: Jira and Confluence REST as the user, for two jobs only (D3):
//   1. fields the Teamwork Graph doesn't have (JiraWorkItem has no parent, priority, links,
//      updated or creator field), and
//   2. the logged fallback when a graph call fails or no curated query exists.
// It is also a complete GraphSource for a REST-only scan. There is no Teams REST API, so that
// mode approximates the team by the people creating or assigned work in the space, and says so.
//
// Endpoints and scopes (forge MCP get-api-required-scopes):
//   POST /rest/api/3/search/jql                    read:jira-work
//   GET  /rest/api/3/issue/{id}/comment            read:jira-work
//   GET  /wiki/api/v2/spaces/{id}/pages            read:page:confluence    (not declared yet)
//   GET  /wiki/api/v2/pages/{id}                   read:page:confluence    (not declared yet)
//   GET  /wiki/api/v2/pages/{id}/footer-comments   read:comment:confluence (not declared yet)
// Without the Confluence scopes those calls fail; the failure is logged and the scan goes on.
import {
  addFallback,
  emptyLog,
  type Budget,
  type Details,
  type Discovery,
  type GraphSource,
  type ScanTarget,
} from '../engine/ports';
import type {
  Comment,
  Edge,
  Page,
  Person,
  Priority,
  StatusCategory,
  WorkItem,
} from '../engine/types';
import { adfToText, linkedIssueKeys } from './adf';
import { BudgetExhausted, classifyDiscovery, Meter, RateLimited } from './meter';
import { retryAfterMs } from './twg/pacing';

export interface RestResponse<T> {
  status: number;
  body: T | null;
  /** The Retry-After header, on a 429. */
  retryAfter?: string | null;
}

/** Default wait when a 429 gives no Retry-After. */
const REST_RATE_LIMIT_MS = 5000;

/**
 * A 429 ends the batch instead of failing the id: the scan resumes after the server's wait.
 * Rate limiting: https://developer.atlassian.com/cloud/jira/platform/rate-limiting/
 */
function rateLimited(res: { status: number; retryAfter?: string | null }, meter: Meter) {
  if (res.status !== 429) return;
  const wait = retryAfterMs(res.retryAfter) ?? REST_RATE_LIMIT_MS;
  meter.askedToWait(wait);
  throw new RateLimited(wait);
}

export interface JiraUserJson {
  accountId?: string;
  displayName?: string;
  accountType?: string;
}

export interface JiraIssueJson {
  id: string;
  key: string;
  fields: {
    summary?: string;
    status?: { statusCategory?: { key?: string } };
    duedate?: string | null;
    priority?: { name?: string } | null;
    parent?: { id?: string } | null;
    issuetype?: { name?: string; hierarchyLevel?: number };
    issuelinks?: {
      type?: { name?: string; outward?: string };
      outwardIssue?: { id?: string };
    }[];
    updated?: string;
    created?: string;
    project?: { id?: string };
    creator?: JiraUserJson | null;
    reporter?: JiraUserJson | null;
    assignee?: JiraUserJson | null;
  };
}

export interface ConfluencePageJson {
  id: string;
  title?: string;
  spaceId?: string;
  authorId?: string;
  ownerId?: string;
  createdAt?: string;
  version?: { createdAt?: string; authorId?: string };
  body?: { atlas_doc_format?: { value?: string } };
}

export interface ConfluenceCommentJson {
  id: string;
  version?: { authorId?: string; createdAt?: string };
  body?: { atlas_doc_format?: { value?: string } };
}

/** One method per endpoint; src/adapters/forge.ts implements them with `route`. */
export interface RestApi {
  searchJql(body: {
    jql: string;
    fields: string[];
    maxResults: number;
    nextPageToken?: string;
  }): Promise<RestResponse<{ issues?: JiraIssueJson[]; nextPageToken?: string | null }>>;
  issueComments(
    issueId: string,
    startAt: number,
  ): Promise<
    RestResponse<{
      comments?: {
        id: string;
        author?: JiraUserJson;
        body?: unknown;
        created?: string;
        /** Set when the comment is restricted to a role or group. */
        visibility?: unknown;
      }[];
      total?: number;
    }>
  >;
  spacePages(
    spaceId: string,
    cursor?: string,
  ): Promise<RestResponse<{ results?: ConfluencePageJson[]; _links?: { next?: string } }>>;
  page(pageId: string): Promise<RestResponse<ConfluencePageJson>>;
  pageComments(
    pageId: string,
    cursor?: string,
  ): Promise<RestResponse<{ results?: ConfluenceCommentJson[]; _links?: { next?: string } }>>;
}

const JQL_FIELDS = [
  'summary',
  'status',
  'duedate',
  'priority',
  'parent',
  'issuetype',
  'issuelinks',
  'updated',
  'created',
  'creator',
  'reporter',
  'assignee',
];

const STATUS: Record<string, StatusCategory> = {
  new: 'todo',
  indeterminate: 'in_progress',
  done: 'done',
};
const PRIORITIES: readonly Priority[] = ['highest', 'high', 'medium', 'low', 'lowest'];

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null);
const cursorOf = (next: string | undefined) =>
  next ? (new URL(next, 'https://x').searchParams.get('cursor') ?? undefined) : undefined;
const failed = (status: number) => `HTTP ${status}`;

export const jiraUser = (u: JiraUserJson | null | undefined): Person | undefined =>
  u?.accountId
    ? {
        id: u.accountId,
        name: u.displayName ?? u.accountId,
        accountType: u.accountType === 'atlassian' ? 'atlassian' : 'app',
        teamIds: [],
      }
    : undefined;

export interface JiraItems {
  items: WorkItem[];
  people: Person[];
  /** created/assigned/reported edges from REST. */
  edges: Edge[];
}

/** Maps one JQL issue to the domain model (parent, priority, links, updated, creator included). */
export function mapIssue(i: JiraIssueJson, spaceId: string): WorkItem {
  const f = i.fields;
  const priority = f.priority?.name?.toLowerCase() as Priority | undefined;
  const epic = f.issuetype?.name === 'Epic' || f.issuetype?.hierarchyLevel === 1;
  return {
    id: i.id,
    key: i.key,
    title: f.summary ?? i.key,
    kind: epic ? 'epic' : 'workItem',
    spaceId,
    status: STATUS[f.status?.statusCategory?.key ?? ''] ?? 'todo',
    priority: priority && PRIORITIES.includes(priority) ? priority : null,
    due: day(f.duedate),
    parentId: f.parent?.id ?? null,
    links: (f.issuelinks ?? [])
      .filter((l) => l.outwardIssue?.id)
      .map((l) => ({
        type: /block/i.test(`${l.type?.name ?? ''} ${l.type?.outward ?? ''}`)
          ? ('blocks' as const)
          : ('relates' as const),
        targetId: l.outwardIssue?.id ?? '',
      })),
    goalIds: [],
    updated: f.updated ?? null,
  };
}

/** Plain text from an ADF JSON string; a body that isn't JSON is kept as it is. */
export function adfValueText(value: string | undefined): string {
  if (!value) return '';
  try {
    return adfToText(JSON.parse(value) as unknown).trim();
  } catch {
    return value;
  }
}

export class RestGraphSource implements GraphSource {
  readonly source = 'rest' as const;

  constructor(private readonly api: RestApi) {}

  /**
   * The work items of a Jira space with the fields the graph lacks: all live work, and done work
   * updated in the last 180 days. Older done work adds almost nothing: knowledge halves every
   * τ·ln 2 ≈ 31 days (τ = 45), so after 180 days an edge keeps ~2% of its weight (D12).
   */
  async jiraItems(spaceKey: string, spaceId: string, meter: Meter): Promise<JiraItems> {
    return this.search(
      `project = "${spaceKey}" AND (statusCategory != Done OR updated >= -180d) ORDER BY key ASC`,
      JQL_FIELDS,
      () => spaceId,
      meter,
    );
  }

  /**
   * Work items by id, in any space: the items the team's work links to elsewhere. No curated
   * Teamwork Graph query fetches one work item by id, so this is a REST supplement (D3).
   */
  async jiraItemsById(ids: readonly string[], meter: Meter): Promise<JiraItems> {
    const safe = ids.filter((id) => /^\d+$/.test(id));
    if (!safe.length) return { items: [], people: [], edges: [] };
    return this.search(
      `id in (${safe.join(',')}) ORDER BY key ASC`,
      [...JQL_FIELDS, 'project'],
      (i) => i.fields.project?.id ?? '',
      meter,
    );
  }

  private async search(
    jql: string,
    fields: string[],
    spaceOf: (i: JiraIssueJson) => string,
    meter: Meter,
  ): Promise<JiraItems> {
    const out: JiraItems = { items: [], people: [], edges: [] };
    const people = new Map<string, Person>();
    let token: string | undefined;
    do {
      if (!meter.fits()) throw new BudgetExhausted();
      meter.count();
      const res = await this.api.searchJql({
        jql,
        fields,
        maxResults: 100,
        ...(token && { nextPageToken: token }),
      });
      rateLimited(res, meter);
      if (res.status !== 200 || !res.body) throw new Error(`Jira search: ${failed(res.status)}`);
      for (const i of res.body.issues ?? []) {
        out.items.push(mapIssue(i, spaceOf(i)));
        const at = i.fields.created ?? '';
        for (const [type, u] of [
          ['created', i.fields.creator],
          ['reported', i.fields.reporter],
          ['assigned', i.fields.assignee],
        ] as const) {
          const p = jiraUser(u);
          if (!p) continue;
          people.set(p.id, p);
          out.edges.push({ type, personId: p.id, targetId: i.id, at, source: 'rest' });
        }
      }
      token = res.body.nextPageToken ?? undefined;
    } while (token);
    out.people = [...people.values()];
    return out;
  }

  /** Comments on one work item (the D3 safety net for jiraWorkItemComments). */
  async issueComments(
    issueId: string,
    meter: Meter,
  ): Promise<{ comments: Comment[]; edges: Edge[]; people: Person[] }> {
    const comments: Comment[] = [];
    const people: Person[] = [];
    for (let startAt = 0; ;) {
      if (!meter.fits()) throw new BudgetExhausted();
      meter.count();
      const res = await this.api.issueComments(issueId, startAt);
      rateLimited(res, meter);
      if (res.status !== 200 || !res.body) throw new Error(`Jira comments: ${failed(res.status)}`);
      const page = res.body.comments ?? [];
      for (const c of page) {
        const p = jiraUser(c.author);
        if (!p) continue;
        people.push(p);
        comments.push({
          id: c.id,
          targetId: issueId,
          authorId: p.id,
          // A restricted comment counts as a signal, but its text is never kept: a brief shown
          // to others must not quote what only a role or group may read (D13).
          text: c.visibility
            ? ''
            : typeof c.body === 'string'
              ? c.body
              : JSON.stringify(c.body ?? ''),
          at: c.created ?? '',
          source: 'rest',
        });
      }
      startAt += page.length;
      if (!page.length || startAt >= (res.body.total ?? 0)) break;
    }
    return { comments, edges: comments.map(commentEdge), people };
  }

  /** Pages of a Confluence space (no curated query lists them). */
  async spacePages(spaceId: string, meter: Meter): Promise<ConfluencePageJson[]> {
    const pages: ConfluencePageJson[] = [];
    let cursor: string | undefined;
    do {
      if (!meter.fits()) throw new BudgetExhausted();
      meter.count();
      const res = await this.api.spacePages(spaceId, cursor);
      rateLimited(res, meter);
      if (res.status !== 200 || !res.body)
        throw new Error(`Confluence pages: ${failed(res.status)}`);
      pages.push(...(res.body.results ?? []));
      cursor = cursorOf(res.body._links?.next);
    } while (cursor);
    return pages;
  }

  /** One page with its body, to find the work items it links to. */
  async page(pageId: string, meter: Meter): Promise<ConfluencePageJson> {
    if (!meter.fits()) throw new BudgetExhausted();
    meter.count();
    const res = await this.api.page(pageId);
    rateLimited(res, meter);
    if (res.status !== 200 || !res.body) throw new Error(`Confluence page: ${failed(res.status)}`);
    return res.body;
  }

  /** Footer comments on a page (no curated query returns Confluence comments). */
  async pageComments(
    pageId: string,
    meter: Meter,
  ): Promise<{ comments: Comment[]; edges: Edge[] }> {
    const comments: Comment[] = [];
    let cursor: string | undefined;
    do {
      if (!meter.fits()) throw new BudgetExhausted();
      meter.count();
      const res = await this.api.pageComments(pageId, cursor);
      rateLimited(res, meter);
      if (res.status !== 200 || !res.body)
        throw new Error(`Confluence comments: ${failed(res.status)}`);
      for (const c of res.body.results ?? [])
        if (c.version?.authorId)
          comments.push({
            id: c.id,
            targetId: pageId,
            authorId: c.version.authorId,
            // The body is ADF as a JSON string (body-format=atlas_doc_format).
            text: adfValueText(c.body?.atlas_doc_format?.value),
            at: c.version.createdAt ?? '',
            source: 'rest',
          });
      cursor = cursorOf(res.body._links?.next);
    } while (cursor);
    return { comments, edges: comments.map(commentEdge) };
  }

  // ---------------------------------------------------------------- REST-only scan

  async discover(target: ScanTarget): Promise<Discovery> {
    if (!('jiraSpaceId' in target))
      throw new Error('A REST-only scan starts from a Jira space: teams have no REST API');
    const meter = new Meter({ maxRequests: 90, maxMs: 20_000 });
    const log = emptyLog();
    const { items, people, edges } = await this.jiraItems(
      target.jiraSpaceKey,
      target.jiraSpaceId,
      meter,
    ).catch((err: unknown) => {
      throw classifyDiscovery(err, meter);
    });
    // Doers on live work stand in for the team: there is no Teams REST API.
    const live = new Set(items.filter((i) => i.status !== 'done').map((i) => i.id));
    const doers = new Set(
      edges.filter((e) => live.has(e.targetId) && e.type !== 'reported').map((e) => e.personId),
    );
    const teamId = `rest:space:${target.jiraSpaceId}`;
    const members = people.filter((p) => doers.has(p.id) && p.accountType === 'atlassian');
    addFallback(
      log,
      'team',
      'Teamwork Graph unavailable: team approximated by the people creating or assigned live work in the space (comment-only people are missing)',
    );
    addFallback(log, 'work items', 'Teamwork Graph unavailable: Jira REST search', items.length);
    log.requests = meter.requests;
    log.durationMs = meter.elapsedMs;
    if (meter.waitMs) log.waitMs = meter.waitMs;
    return {
      teamId,
      teams: [
        {
          id: teamId,
          name: `${target.jiraSpaceKey} (approximated team)`,
          memberIds: members.map((m) => m.id),
          spaceIds: [target.jiraSpaceId],
        },
      ],
      people: people.map((p) => (doers.has(p.id) ? { ...p, teamIds: [teamId] } : p)),
      spaces: [
        {
          id: target.jiraSpaceId,
          key: target.jiraSpaceKey,
          name: target.jiraSpaceKey,
          product: 'jira',
        },
      ],
      workItems: items,
      pages: [],
      edges,
      log,
    };
  }

  async details(discovery: Discovery, ids: readonly string[], budget: Budget): Promise<Details> {
    const meter = new Meter(budget);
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
    const workItems = new Set(discovery.workItems.map((w) => w.id));
    try {
      for (const id of ids) {
        if (!meter.fits(2)) break;
        if (workItems.has(id)) {
          const c = await this.issueComments(id, meter);
          out.people.push(...c.people);
          out.comments.push(...c.comments);
          out.edges.push(...c.edges);
          addFallback(log, 'comments', 'Teamwork Graph unavailable: Jira REST comments');
        }
        out.done.push(id);
      }
    } catch (err) {
      if (!(err instanceof BudgetExhausted)) throw err;
    }
    const items = out.done.filter((id) => workItems.has(id)).length;
    if (items)
      addFallback(
        log,
        'goals',
        'Teamwork Graph unavailable: goals have no REST API, so no item counts as goal-linked',
        items,
      );
    log.requests = meter.requests;
    log.durationMs = meter.elapsedMs;
    if (meter.waitMs) log.waitMs = meter.waitMs;
    return out;
  }
}

export const commentEdge = (c: Comment): Edge => ({
  type: 'commented',
  personId: c.authorId,
  targetId: c.targetId,
  at: c.at,
  source: c.source,
});

/** A Confluence page from REST, mapped to the domain model. */
export function mapRestPage(
  p: ConfluencePageJson,
  issueIdByKey: Map<string, string>,
): { page: Page; edges: Edge[] } {
  const documents = linkedIssueKeys(p.body?.atlas_doc_format?.value ?? '')
    .map((k) => issueIdByKey.get(k))
    .filter((id): id is string => !!id);
  const edges: Edge[] = [];
  if (p.authorId)
    edges.push({
      type: 'created',
      personId: p.authorId,
      targetId: p.id,
      at: p.createdAt ?? '',
      source: 'rest',
    });
  // A page owner defaults to its creator; only a different owner says something new.
  if (p.ownerId && p.ownerId !== p.authorId)
    edges.push({
      type: 'owns',
      personId: p.ownerId,
      targetId: p.id,
      at: p.version?.createdAt ?? p.createdAt ?? '',
      source: 'rest',
    });
  return {
    page: {
      id: p.id,
      title: p.title ?? p.id,
      spaceId: p.spaceId ?? '',
      documents,
      updated: p.version?.createdAt ?? null,
    },
    edges,
  };
}
