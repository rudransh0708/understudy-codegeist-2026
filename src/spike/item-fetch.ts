// Reads one work item as the user. Graph first (D3), curated queries only (D2):
//   - comments: jiraWorkItemComments (the proven ids-only query, then one with text and author);
//   - assignee/reporter: jiraSpaceWorkItems, selecting JiraWorkItem.assignee/.reporter.
// REST is the logged fallback for people and comments. REST also resolves the key to the issue
// and project ids that the graph ARIs need (an id lookup, not a knowledge signal).
// Curated queries: https://developer.atlassian.com/platform/teamwork-graph/curated-queries/
// Fields: https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/JiraWorkItem/
//         https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/JiraWorkItemComment/
import api, { route } from '@forge/api';
import { idsSuffix, twgRequest } from '../adapters/twg/request';
import { buildQueryDocument, findCuratedQuery } from '../adapters/twg/curated';
import {
  adfToText,
  ariTail,
  graphUser,
  workItemPeople,
  type GraphAttempt,
  type ItemComment,
  type JiraUser,
} from './item';
import { elapsed } from './spike-keys';

const message = (err: unknown) =>
  err instanceof Error ? `${err.name}: ${err.message}` : String(err);

interface RestIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    description?: unknown;
    project?: { id?: string };
    assignee?: JiraUser | null;
    reporter?: JiraUser | null;
    comment?: {
      comments?: { id: string; body?: unknown; created?: string; author?: JiraUser }[];
    };
  };
}

export interface FetchedIssue {
  id: string;
  key: string;
  projectId?: string;
  summary: string;
  description: string;
  assignee?: JiraUser;
  reporter?: JiraUser;
  restComments: ItemComment[];
  ms: number;
}

const person = (u: JiraUser | null | undefined): JiraUser | undefined =>
  u?.accountId
    ? { accountId: u.accountId, displayName: u.displayName, accountType: u.accountType }
    : undefined;

/** GET /rest/api/3/issue/{key} needs read:jira-work (forge MCP get-api-required-scopes). */
export async function fetchIssue(issueKey: string): Promise<FetchedIssue> {
  const start = Date.now();
  const res = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,project,assignee,reporter,comment`,
    );
  if (!res.ok) throw new Error(`Jira REST GET issue ${issueKey}: HTTP ${res.status}`);
  const body = (await res.json()) as RestIssue;
  return {
    id: body.id,
    key: body.key,
    projectId: body.fields.project?.id,
    summary: body.fields.summary ?? '',
    description: adfToText(body.fields.description),
    assignee: person(body.fields.assignee),
    reporter: person(body.fields.reporter),
    // Only id, text, time and author id/name are kept; never email.
    restComments: (body.fields.comment?.comments ?? []).map((c) => ({
      id: c.id,
      text: adfToText(c.body),
      createdAt: c.created,
      author: { accountId: c.author?.accountId, name: c.author?.displayName },
      source: 'rest' as const,
    })),
    ms: elapsed(start),
  };
}

/** GET /rest/api/3/myself (read:jira-user): who asUser() really runs as. */
export async function myAccountId(): Promise<string | undefined> {
  const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
  if (!res.ok) return undefined;
  return ((await res.json()) as { accountId?: string }).accountId;
}

/** One graph request, recorded in `log` with its full error text (truncated). */
async function twg(
  cloudId: string,
  log: GraphAttempt[],
  name: string,
  query: string,
  variables: Record<string, unknown>,
  field: string,
) {
  const start = Date.now();
  try {
    const res = await twgRequest(query, variables, cloudId);
    const body = res.body;
    const ok = res.status >= 200 && res.status < 300;
    const error = !ok
      ? `HTTP ${res.status}${body.errors?.length ? `: ${body.errors.map((e) => e.message).join('; ')}` : ''}`
      : body.errors?.length
        ? body.errors.map((e) => e.message).join('; ')
        : undefined;
    const conn = body.data?.[field] as
      { edges?: unknown[]; pageInfo?: { hasNextPage?: boolean; endCursor?: string } } | undefined;
    log.push({
      query: name,
      ok: !error,
      ms: elapsed(start),
      rows: conn?.edges?.length ?? 0,
      ...(error && { error: `${error.slice(0, 300)}${idsSuffix(res.ids)}` }),
    });
    return { error, conn };
  } catch (err) {
    log.push({ query: name, ok: false, ms: elapsed(start), error: message(err).slice(0, 300) });
    return { error: message(err), conn: undefined };
  }
}

const COMMENTS_PROVEN = findCuratedQuery('jiraWorkItemComments_P3650D');

const commentDetailsQuery = (
  withAuthor: boolean,
) => `query understudy_itemComments($input: ID!, $first: Int, $since: String!) {
  jiraWorkItemComments(id: $input, first: $first, since: $since) {
    edges { node { __typename ... on JiraWorkItemComment { id content createdAt${
      withAuthor ? ' author { __typename ... on AtlassianUser { id name } }' : ''
    } } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

interface CommentNode {
  id?: string;
  content?: string | null;
  createdAt?: string | null;
  author?: unknown;
}

export interface GraphComments {
  ok: boolean;
  comments: ItemComment[];
  rawIds: string[];
  withAuthors: boolean;
  /** Why the caller must fall back to REST, if it must. */
  fallbackReason?: string;
}

export async function fetchGraphComments(
  cloudId: string,
  issueId: string,
  log: GraphAttempt[],
): Promise<GraphComments> {
  const variables = {
    input: `ari:cloud:jira:${cloudId}:issue/${issueId}`,
    first: 25,
    since: 'P3650D',
  };
  // 1. The exact curated document that passed the Northwind check in resolvers (ids only). It
  //    separates "the graph is unavailable here" from "a field selection is wrong".
  if (COMMENTS_PROVEN)
    await twg(
      cloudId,
      log,
      'jiraWorkItemComments (ids, proven)',
      buildQueryDocument(COMMENTS_PROVEN),
      variables,
      'jiraWorkItemComments',
    );
  // 2. Text and author, then text only if the author fragment is rejected.
  let withAuthors = true;
  let r = await twg(
    cloudId,
    log,
    'jiraWorkItemComments (content, author)',
    commentDetailsQuery(true),
    variables,
    'jiraWorkItemComments',
  );
  if (r.error) {
    withAuthors = false;
    r = await twg(
      cloudId,
      log,
      'jiraWorkItemComments (content)',
      commentDetailsQuery(false),
      variables,
      'jiraWorkItemComments',
    );
  }
  if (r.error)
    return {
      ok: false,
      comments: [],
      rawIds: [],
      withAuthors: false,
      fallbackReason: `graph comments failed: ${r.error.slice(0, 200)}`,
    };
  const nodes = ((r.conn?.edges ?? []) as { node?: CommentNode | null }[])
    .map((e) => e?.node)
    .filter((n): n is CommentNode => typeof n?.id === 'string');
  const comments = nodes.map((n) => {
    const author = graphUser(n.author);
    return {
      id: ariTail(n.id as string),
      text: n.content ?? '',
      createdAt: n.createdAt ?? undefined,
      ...(author && { author: { accountId: author.accountId, name: author.displayName } }),
      source: 'teamwork-graph' as const,
    };
  });
  return {
    ok: true,
    comments,
    rawIds: nodes.map((n) => n.id as string),
    withAuthors: withAuthors && comments.some((c) => c.author),
    ...(r.conn?.pageInfo?.hasNextPage && {
      fallbackReason: 'more than 25 comments (paging not done in the spike)',
    }),
  };
}

const spaceItemsQuery = `query understudy_itemPeople($input: ID!, $first: Int, $after: String) {
  jiraSpaceWorkItems(spaceAri: $input, first: $first, after: $after) {
    edges { node { __typename ... on JiraWorkItem { id key assignee { __typename ... on AtlassianUser { id name } } reporter { __typename ... on AtlassianUser { id name } } } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

/** Assignee and reporter from the graph. At most 4 pages (100 items) for the spike. */
export async function fetchGraphPeople(
  cloudId: string,
  projectId: string,
  issueKey: string,
  log: GraphAttempt[],
): Promise<{ ok: boolean; assignee?: JiraUser; reporter?: JiraUser; fallbackReason?: string }> {
  let after: string | undefined;
  for (let page = 1; page <= 4; page++) {
    const r = await twg(
      cloudId,
      log,
      `jiraSpaceWorkItems (assignee, reporter) p${page}`,
      spaceItemsQuery,
      {
        input: `ari:cloud:jira:${cloudId}:project/${projectId}`,
        first: 25,
        ...(after && { after }),
      },
      'jiraSpaceWorkItems',
    );
    if (r.error)
      return { ok: false, fallbackReason: `graph people failed: ${r.error.slice(0, 200)}` };
    const hit = workItemPeople(r.conn?.edges, issueKey);
    if (hit.found) return { ok: true, assignee: hit.assignee, reporter: hit.reporter };
    if (!r.conn?.pageInfo?.hasNextPage || !r.conn.pageInfo.endCursor) break;
    after = r.conn.pageInfo.endCursor;
  }
  return {
    ok: false,
    fallbackReason: `${issueKey} not found in the space's first 100 graph work items`,
  };
}
