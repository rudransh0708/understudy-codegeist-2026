// A fake Atlassian site built from the Northwind fixture. It answers the curated Teamwork Graph
// queries and the Jira/Confluence REST endpoints the adapters use, in the response shapes of the
// docs (object-type and REST references), with real paging (first/after, nextPageToken,
// _links.next) and failure injection. These are simulated responses, not live recordings: the
// graph was failing when Step 2 was built (docs/spike-1c.md, open issue).
import fixture from '../fixtures/northwind.graph.json';
import type { GraphCall } from '../../src/adapters/twg/connection';
import type { GraphQLResponse } from '../../src/adapters/twg/paging';
import type { RestApi } from '../../src/adapters/rest';
import { offsetToDate, resolveSnapshot, type GraphSnapshot } from '../../src/engine/graph';
import { Pacer, type CallPolicy } from '../../src/adapters/twg/pacing';

export const CLOUD = 'cloud-1';
const NW_REF = new Date('2026-12-03T12:00:00Z');

export interface FakeOptions {
  /** Fail every call to these curated fields, with a request id. */
  failFields?: string[];
  /** Fail this share of graph calls at random (seeded), like the open issue. */
  failRate?: number;
  /** Confluence REST answers 403, as without the Confluence scopes. */
  confluence?: boolean;
  /** A 429 storm: graph calls number `from` (0-based) to `from + count - 1` answer HTTP 429
   *  with Retry-After `retryAfterS` (default 30). */
  rateLimit?: { from: number; count: number; retryAfterS?: number };
  /**
   * Live 9 Dec ~16:10Z: HTTP 200 with a GraphQL error wrapping a downstream 429 (Goals,
   * "townsquare"). Counts only calls to `field` when given (`from` is then that field's nth).
   */
  wrapped429?: { from: number; count: number; field?: string };
  /** Live 9 Dec: graph calls `from` … answer "Permission checks are temporarily unavailable". */
  transient?: { from: number; count: number };
  /** No Atlassian team is linked to any space (a site without Teams set up). */
  noTeams?: boolean;
  /** The same for Jira search (REST): searchJql calls `from` … answer 429. */
  restRateLimit?: { from: number; count: number; retryAfterS?: number };
}

/** The live text (9 Dec): a rate limit from Atlassian Goals, wrapped in a GraphQL error. */
export const WRAPPED_429 =
  'The underlying service call failed. The underlying service townsquare status code is: 429';

/**
 * A fake site for any fixture: `spaceIds` maps fixture space ids to the numeric ids a real site
 * would use. Northwind's is the default export below; the judge-site matrix builds others.
 */
export function fakeSite(
  data: GraphSnapshot,
  SPACE_IDS: Record<string, string>,
  REF: Date = NW_REF,
) {
  const iso = (day: string) => `${day}T10:00:00.000Z`;
  const f = resolveSnapshot(data, REF);
  const commentAt = (c: { atOffsetDays: number }) => iso(offsetToDate(c.atOffsetDays, REF));

  // Ids as a real site would have them.
  const spaceKey = (id: string) => f.spaces.find((s) => s.id === id)?.key ?? '';
  const accountOf = (personId: string) => `acc-${personId.split(':').pop()}`;
  const teamAriOf = (teamId: string) => `ari:cloud:identity::team/${teamId.split(':').pop()}`;
  const issueIds = new Map<string, string>();
  const keys = new Map<string, string>();
  const pageIds = new Map<string, string>();
  {
    const counters = new Map<string, number>();
    let n = 30000;
    for (const i of f.items) {
      if (i.kind === 'epic' || i.kind === 'workItem') {
        const key = spaceKey(i.spaceId ?? '');
        const next = (counters.get(key) ?? 0) + 1;
        counters.set(key, next);
        keys.set(i.id, `${key}-${next}`);
        issueIds.set(i.id, String(n++));
      }
      if (i.kind === 'page') pageIds.set(i.id, String(n++));
    }
  }
  const fakeIds = { issueIds, keys, pageIds, accountOf, teamAriOf, SPACE_IDS };
  const byIssueId = new Map([...issueIds].map(([k, v]) => [v, k]));
  const byPageId = new Map([...pageIds].map(([k, v]) => [v, k]));
  const personNode = (personId: string) => ({
    __typename: 'AtlassianUser',
    id: `ari:cloud:identity::user/${accountOf(personId)}`,
    name: f.people.find((p) => p.id === personId)?.name,
  });
  const edgesOn = (itemId: string, type: string) =>
    f.edges.filter((e) => e.itemId === itemId && e.type === type);
  const tail = (ari: string) => ari.slice(ari.lastIndexOf('/') + 1);
  const spaceFromAri = (ari: string) =>
    Object.entries(SPACE_IDS).find(([, id]) => id === tail(ari))?.[0];
  const browseUrl = (itemId: string) => `https://site.example/browse/${keys.get(itemId)}`;

  function pageBody(itemId: string): string {
    const docs = f.links.filter((l) => l.type === 'documents' && l.fromId === itemId);
    return JSON.stringify({
      type: 'doc',
      version: 1,
      content: docs.map((d) => ({
        type: 'paragraph',
        content: [{ type: 'text', text: `Related work: ${browseUrl(d.toId)}` }],
      })),
    });
  }

  function graphNodes(field: string, input: string): unknown[] | undefined {
    switch (field) {
      case 'atlassianTeamsBySpace': {
        const space = spaceFromAri(input);
        return f.teams
          .filter((t) => space && t.spaceIds.includes(space))
          .map((t) => ({ __typename: 'AtlassianTeam', id: teamAriOf(t.id), displayName: t.name }));
      }
      case 'atlassianTeamMembers': {
        const team = f.teams.find((t) => teamAriOf(t.id) === input);
        return team?.memberIds.map(personNode);
      }
      case 'spacesByAtlassianTeam': {
        const team = f.teams.find((t) => teamAriOf(t.id) === input);
        return team?.spaceIds.map((id) => {
          const s = f.spaces.find((x) => x.id === id);
          return s?.product === 'jira'
            ? {
                __typename: 'JiraSpace',
                id: `ari:cloud:jira:${CLOUD}:project/${SPACE_IDS[id]}`,
                jiraKey: s.key,
                jiraName: s.name,
              }
            : {
                __typename: 'ConfluenceSpace',
                id: `ari:cloud:confluence:${CLOUD}:space/${SPACE_IDS[id]}`,
                confluenceKey: s?.key,
                confluenceName: s?.name,
              };
        });
      }
      case 'jiraSpaceWorkItems': {
        const space = spaceFromAri(input);
        return f.items
          .filter((i) => i.spaceId === space && (i.kind === 'epic' || i.kind === 'workItem'))
          .map((i) => ({
            __typename: 'JiraWorkItem',
            id: `ari:cloud:jira:${CLOUD}:issue/${issueIds.get(i.id)}`,
            key: keys.get(i.id),
            summary: i.title,
            dueAt: i.dueDate ? iso(i.dueDate) : null,
            createdAt: iso(edgesOn(i.id, 'created')[0]?.at ?? f.referenceDate),
            issueType: { name: i.kind === 'epic' ? 'Epic' : 'Task' },
            status: {
              statusCategory: {
                key: { todo: 'new', in_progress: 'indeterminate', done: 'done' }[i.status],
              },
            },
            assignee: edgesOn(i.id, 'assigned')[0]
              ? personNode(edgesOn(i.id, 'assigned')[0]?.personId ?? '')
              : null,
            // The seed never changed a reporter: Jira sets it to the creator.
            reporter: edgesOn(i.id, 'created')[0]
              ? personNode(edgesOn(i.id, 'created')[0]?.personId ?? '')
              : null,
          }));
      }
      case 'jiraWorkItemComments': {
        const item = byIssueId.get(tail(input));
        return f.comments
          .filter((c) => c.itemId === item)
          .map((c) => ({
            __typename: 'JiraWorkItemComment',
            id: `ari:cloud:jira:${CLOUD}:issue-comment/${c.id.replace(/\W/g, '')}`,
            content: c.text,
            createdAt: commentAt(c),
            author: personNode(c.authorId),
          }));
      }
      case 'jiraWorkItemGoals': {
        const item = byIssueId.get(tail(input));
        return f.links
          .filter((l) => l.type === 'contributesTo' && l.fromId === item)
          .map((l) => ({
            __typename: 'AtlassianGoal',
            id: `ari:cloud:townsquare:${CLOUD}:goal/${l.toId.split(':').pop()}`,
            name: f.items.find((i) => i.id === l.toId)?.title,
          }));
      }
      case 'confluencePageContributors': {
        const page = byPageId.get(tail(input));
        // Contributors include the creator, as Confluence reports them.
        return [...edgesOn(page ?? '', 'created'), ...edgesOn(page ?? '', 'edited')].map((e) =>
          personNode(e.personId),
        );
      }
      case 'atlassianUserAssignedJiraWorkItems': {
        const person = f.people.find((p) => input.endsWith(accountOf(p.id)));
        return f.edges
          .filter((e) => e.personId === person?.id && e.type === 'assigned')
          .map((e) => f.items.find((i) => i.id === e.itemId))
          .map((i) => ({
            __typename: 'JiraWorkItem',
            id: `ari:cloud:jira:${CLOUD}:issue/${issueIds.get(i?.id ?? '')}`,
            status: {
              statusCategory: {
                key: { todo: 'new', in_progress: 'indeterminate', done: 'done' }[
                  i?.status ?? 'todo'
                ],
              },
            },
          }));
      }
      case 'atlassianUserWorkQuery': {
        const person = f.people.find((p) => input.endsWith(accountOf(p.id)));
        const touched = f.edges.filter(
          (e) => e.personId === person?.id && (e.type === 'created' || e.type === 'edited'),
        );
        return [...new Set(touched.map((e) => e.itemId))].map((itemId) => {
          const i = f.items.find((x) => x.id === itemId);
          if (i?.kind !== 'page')
            return {
              __typename: 'JiraWorkItem',
              id: `ari:cloud:jira:${CLOUD}:issue/${issueIds.get(itemId)}`,
            };
          const author = edgesOn(itemId, 'created')[0]?.personId ?? '';
          return {
            __typename: 'ConfluencePage',
            id: `ari:cloud:confluence:${CLOUD}:page/${pageIds.get(itemId)}`,
            pageId: pageIds.get(itemId),
            title: i.title,
            createdAt: iso(edgesOn(itemId, 'created')[0]?.at ?? f.referenceDate),
            lastUpdatedAt: iso(
              edgesOn(itemId, 'edited')[0]?.at ??
                edgesOn(itemId, 'created')[0]?.at ??
                f.referenceDate,
            ),
            space: { id: `ari:cloud:confluence:${CLOUD}:space/${SPACE_IDS[i.spaceId ?? '']}` },
            author: personNode(author),
            owner: personNode(author),
            content: { atlasDocFormat: { value: pageBody(itemId) } },
          };
        });
      }
    }
    return undefined;
  }

  const inStorm = (n: number, storm?: { from: number; count: number }) =>
    Boolean(storm && n >= storm.from && n < storm.from + storm.count);

  function fakeGraph(opts: FakeOptions = {}): GraphCall & { calls: string[] } {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const calls: string[] = [];
    const call: GraphCall = async (document, variables) => {
      const ids: Record<string, string> = {};
      const field = /\{\s*(\w+)\(/.exec(document)?.[1] ?? '';
      calls.push(field);
      if (inStorm(calls.length - 1, opts.rateLimit))
        return {
          status: 429,
          body: { data: null, errors: [{ message: 'Rate limit exceeded for this request.' }] },
          ids: {} as Record<string, string>,
          retryAfter: String(opts.rateLimit?.retryAfterS ?? 30),
        };
      const w = opts.wrapped429;
      const nth = w?.field ? calls.filter((c) => c === w.field).length - 1 : calls.length - 1;
      if (w && (!w.field || w.field === field) && inStorm(nth, w))
        return {
          status: 200,
          body: { data: null, errors: [{ message: WRAPPED_429 }] },
          ids: {} as Record<string, string>,
          retryAfter: null,
        };
      if (inStorm(calls.length - 1, opts.transient))
        return {
          status: 200,
          body: {
            data: null,
            errors: [
              {
                message:
                  'Permission checks are temporarily unavailable. Please retry after a short delay.',
                extensions: { request_id: `req-${calls.length}` },
              },
            ],
          },
          ids: { request_id: `req-${calls.length}` } as Record<string, string>,
          retryAfter: null,
        };
      if (opts.failFields?.includes(field) || (opts.failRate && random() < opts.failRate)) {
        const body: GraphQLResponse = {
          data: null,
          errors: [
            {
              message: 'User is not permitted to query this organization',
              extensions: { request_id: `req-${calls.length}` },
            },
          ],
        };
        return {
          status: 200,
          body,
          ids: { 'errors[0].extensions.request_id': `req-${calls.length}` },
        };
      }
      const all =
        opts.noTeams && field === 'atlassianTeamsBySpace'
          ? []
          : (graphNodes(field, String(variables.input)) ?? []);
      const first = Number(variables.first ?? 25);
      const start = Number(variables.after ?? 0);
      const page = all.slice(start, start + first);
      const hasNextPage = start + first < all.length;
      return {
        status: 200,
        body: {
          data: {
            [field]: {
              edges: page.map((node) => ({ node })),
              pageInfo: { hasNextPage, endCursor: hasNextPage ? String(start + first) : null },
            },
          },
        },
        ids,
      };
    };
    return Object.assign(call, { calls });
  }

  const jiraUser = (personId: string | undefined) =>
    personId
      ? {
          accountId: accountOf(personId),
          displayName: f.people.find((p) => p.id === personId)?.name,
          accountType: 'atlassian',
        }
      : null;

  function fakeRest(opts: FakeOptions = {}): RestApi & { calls: string[] } {
    const calls: string[] = [];
    const forbidden = { status: 403, body: null };
    const api: RestApi = {
      async searchJql(body) {
        calls.push('searchJql');
        if (inStorm(calls.filter((c) => c === 'searchJql').length - 1, opts.restRateLimit))
          return {
            status: 429,
            body: null,
            retryAfter: String(opts.restRateLimit?.retryAfterS ?? 20),
          };
        const key = /project = "(\w+)"/.exec(body.jql)?.[1];
        const ids = /id in \(([\d,]+)\)/.exec(body.jql)?.[1]?.split(',');
        const items = f.items.filter(
          (i) =>
            (i.kind === 'epic' || i.kind === 'workItem') &&
            (ids ? ids.includes(issueIds.get(i.id) ?? '') : spaceKey(i.spaceId ?? '') === key),
        );
        const start = Number(body.nextPageToken ?? 0);
        const page = items.slice(start, start + body.maxResults);
        const next =
          start + body.maxResults < items.length ? String(start + body.maxResults) : null;
        return {
          status: 200,
          body: {
            nextPageToken: next,
            issues: page.map((i) => ({
              id: issueIds.get(i.id) ?? '',
              key: keys.get(i.id) ?? '',
              fields: {
                summary: i.title,
                status: {
                  statusCategory: {
                    key: { todo: 'new', in_progress: 'indeterminate', done: 'done' }[i.status],
                  },
                },
                duedate: i.dueDate,
                priority: { name: 'Medium' },
                parent: i.parentId ? { id: issueIds.get(i.parentId) } : null,
                issuetype: {
                  name: i.kind === 'epic' ? 'Epic' : 'Task',
                  hierarchyLevel: i.kind === 'epic' ? 1 : 0,
                },
                issuelinks: f.links
                  .filter((l) => l.type === 'relates' && l.fromId === i.id)
                  .map((l) => ({
                    type: { name: 'Relates', outward: 'relates to' },
                    outwardIssue: { id: issueIds.get(l.toId) },
                  })),
                updated: iso(f.referenceDate),
                created: iso(edgesOn(i.id, 'created')[0]?.at ?? f.referenceDate),
                creator: jiraUser(edgesOn(i.id, 'created')[0]?.personId),
                reporter: jiraUser(edgesOn(i.id, 'created')[0]?.personId),
                assignee: jiraUser(edgesOn(i.id, 'assigned')[0]?.personId),
                project: { id: SPACE_IDS[i.spaceId ?? ''] ?? '' },
              },
            })),
          },
        };
      },
      async issueComments(issueId, startAt) {
        calls.push('issueComments');
        const all = f.comments.filter((c) => c.itemId === byIssueId.get(issueId));
        return {
          status: 200,
          body: {
            total: all.length,
            comments: all.slice(startAt, startAt + 50).map((c) => ({
              id: c.id,
              author: jiraUser(c.authorId) ?? undefined,
              body: c.text,
              created: commentAt(c),
            })),
          },
        };
      },
      async spacePages(spaceId) {
        calls.push('spacePages');
        if (opts.confluence === false) return forbidden;
        const space = Object.entries(SPACE_IDS).find(([, id]) => id === spaceId)?.[0];
        return {
          status: 200,
          body: {
            results: f.items
              .filter((i) => i.kind === 'page' && i.spaceId === space)
              .map((i) => ({ id: pageIds.get(i.id) ?? '' })),
          },
        };
      },
      async page(pageId) {
        calls.push('page');
        if (opts.confluence === false) return forbidden;
        const itemId = byPageId.get(pageId) ?? '';
        const author = edgesOn(itemId, 'created')[0]?.personId ?? '';
        return {
          status: 200,
          body: {
            id: pageId,
            title: f.items.find((i) => i.id === itemId)?.title,
            spaceId: SPACE_IDS[f.items.find((i) => i.id === itemId)?.spaceId ?? ''],
            authorId: accountOf(author),
            ownerId: accountOf(author),
            createdAt: iso(f.referenceDate),
            version: { createdAt: iso(f.referenceDate) },
            body: { atlas_doc_format: { value: pageBody(itemId) } },
          },
        };
      },
      async pageComments(pageId) {
        calls.push('pageComments');
        if (opts.confluence === false) return forbidden;
        return {
          status: 200,
          body: {
            results: f.comments
              .filter((c) => c.itemId === byPageId.get(pageId))
              .map((c) => ({
                id: c.id,
                version: { authorId: accountOf(c.authorId), createdAt: commentAt(c) },
                // As Confluence returns it with body-format=atlas_doc_format: ADF as a JSON string.
                body: {
                  atlas_doc_format: {
                    value: JSON.stringify({
                      type: 'doc',
                      version: 1,
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: c.text }] }],
                    }),
                  },
                },
              })),
          },
        };
      },
    };
    return Object.assign(api, { calls });
  }

  /** Graph calls in tests never sleep: pacing and backoff are tested in twg-retry.test.ts. */
  return { fakeGraph, fakeRest, fakeIds };
}

const northwind = fakeSite(fixture as GraphSnapshot, {
  'nw:space:PAY': '10000',
  'nw:space:NWPLAT': '10001',
  'nw:space:NWP': '20000',
});
export const { fakeGraph, fakeRest, fakeIds } = northwind;

export const instantPolicy = (onNoRoom: CallPolicy['onNoRoom']): CallPolicy => ({
  transientMs: [],
  rateLimitMs: [],
  jitter: () => 1,
  sleep: async () => undefined,
  pacer: new Pacer(),
  onNoRoom,
});
