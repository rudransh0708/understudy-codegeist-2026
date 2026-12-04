// Reads one work item as the user: REST for the issue fields, Teamwork Graph for its comments
// (graph first, D3; REST comments are the counted fallback).
import api, { route } from '@forge/api';
import { adfToText, ariTail, type ItemComment, type JiraUser } from './item';
import { elapsed } from './spike-keys';
import type { GraphQLResponse } from './twg';

const message = (err: unknown) =>
  err instanceof Error ? `${err.name}: ${err.message}` : String(err);

interface RestIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    description?: unknown;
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
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,assignee,reporter,comment`,
    );
  if (!res.ok) throw new Error(`Jira REST GET issue ${issueKey}: HTTP ${res.status}`);
  const body = (await res.json()) as RestIssue;
  return {
    id: body.id,
    key: body.key,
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

// Field names from the object reference:
// https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/JiraWorkItemComment/
// `author` is typed `User`, which the docs don't expand; the AtlassianUser fragment is a guess the
// spike tests, with an ids-and-content query as the fallback if it fails validation.
const commentsQuery = (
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
  author?: { id?: string; name?: string } | null;
}

export interface GraphComments {
  ok: boolean;
  ms: number;
  comments: ItemComment[];
  rawIds: string[];
  authorField: 'ok' | 'failed' | 'not tried';
  hasNextPage: boolean;
  error?: string;
}

export async function fetchGraphComments(cloudId: string, issueId: string): Promise<GraphComments> {
  const start = Date.now();
  const variables = {
    input: `ari:cloud:jira:${cloudId}:issue/${issueId}`,
    first: 25,
    since: 'P3650D',
  };
  const send = async (withAuthor: boolean) => {
    const res = await api.asUser().requestTeamworkGraph(commentsQuery(withAuthor), variables);
    const body = (await res.json().catch(() => ({}))) as GraphQLResponse;
    const error = !res.ok
      ? `HTTP ${res.status}`
      : body.errors?.length
        ? body.errors.map((e) => e.message).join('; ')
        : undefined;
    return { body, error };
  };
  try {
    let authorField: GraphComments['authorField'] = 'ok';
    let r = await send(true);
    if (r.error) {
      authorField = 'failed';
      r = await send(false);
    }
    if (r.error)
      return {
        ok: false,
        ms: elapsed(start),
        comments: [],
        rawIds: [],
        authorField,
        hasNextPage: false,
        error: r.error,
      };
    const conn = r.body.data?.jiraWorkItemComments as
      { edges?: { node: CommentNode | null }[]; pageInfo?: { hasNextPage?: boolean } } | undefined;
    const nodes = (conn?.edges ?? [])
      .map((e) => e.node)
      .filter((n): n is CommentNode => Boolean(n?.id));
    return {
      ok: true,
      ms: elapsed(start),
      rawIds: nodes.map((n) => n.id as string),
      comments: nodes.map((n) => ({
        id: ariTail(n.id as string),
        text: n.content ?? '',
        createdAt: n.createdAt ?? undefined,
        author: n.author?.id ? { accountId: ariTail(n.author.id), name: n.author.name } : undefined,
        source: 'teamwork-graph' as const,
      })),
      authorField,
      hasNextPage: Boolean(conn?.pageInfo?.hasNextPage),
    };
  } catch (err) {
    return {
      ok: false,
      ms: elapsed(start),
      comments: [],
      rawIds: [],
      authorField: 'not tried',
      hasNextPage: false,
      error: message(err),
    };
  }
}
