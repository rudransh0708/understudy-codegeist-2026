// Read-side helpers shared by seed, verify, reset and refresh-dates. Every endpoint is from the
// Jira Cloud REST v3 or Confluence Cloud REST v1/v2 reference:
//   https://developer.atlassian.com/cloud/jira/platform/rest/v3/
//   https://developer.atlassian.com/cloud/confluence/rest/v2/
//   https://developer.atlassian.com/cloud/confluence/rest/v1/intro/
import { Client } from './http';
import type { SeedEnv } from './env';
import type { Spec, Status } from './spec';

export type Clients = Map<string, Client>;

export function makeClients(env: SeedEnv, dryRun: boolean): Clients {
  return new Map([...env.users].map(([k, u]) => [k, new Client(env.site, u, { dryRun })]));
}

export function client(clients: Clients, key: string): Client {
  const c = clients.get(key);
  if (!c) throw new Error(`no client for ${key}`);
  return c;
}

/** Jira status category for each spec status. */
export const CATEGORY: Record<Status, string> = {
  todo: 'new',
  in_progress: 'indeterminate',
  done: 'done',
};

export interface Account {
  accountId: string;
  accountType: string;
  active: boolean;
}

/** GET /rest/api/3/myself for every seed user. */
export async function accounts(clients: Clients): Promise<Map<string, Account>> {
  const out = new Map<string, Account>();
  for (const [k, c] of clients) out.set(k, await c.get<Account>('/rest/api/3/myself'));
  return out;
}

export interface ProjectInfo {
  id: string;
  key: string;
  name: string;
  style: string;
  epicTypeId: string;
  taskTypeId: string;
}

interface IssueType {
  id: string;
  name: string;
  hierarchyLevel: number;
  subtask: boolean;
}

/** GET /rest/api/3/project/{key}; team-managed projects list their own issue types. */
export async function project(c: Client, key: string): Promise<ProjectInfo> {
  const p = await c.get<{
    id: string;
    key: string;
    name: string;
    style: string;
    issueTypes: IssueType[];
  }>(`/rest/api/3/project/${encodeURIComponent(key)}`);
  const epic = p.issueTypes.find((t) => t.hierarchyLevel === 1);
  const task = p.issueTypes.find((t) => t.name === 'Task' && !t.subtask);
  if (!epic || !task) throw new Error(`${key}: needs Epic and Task work types`);
  return {
    id: p.id,
    key: p.key,
    name: p.name,
    style: p.style,
    epicTypeId: epic.id,
    taskTypeId: task.id,
  };
}

/** Field ids on the create screen: GET /rest/api/3/issue/createmeta/{key}/issuetypes/{id}. */
export async function createFields(
  c: Client,
  projectKey: string,
  typeId: string,
): Promise<string[]> {
  const res = await c.get<{ fields?: { fieldId: string }[]; results?: { fieldId: string }[] }>(
    `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes/${typeId}?maxResults=200`,
  );
  return (res.fields ?? res.results ?? []).map((f) => f.fieldId);
}

export const JIRA_PERMISSIONS = [
  'BROWSE_PROJECTS',
  'CREATE_ISSUES',
  'EDIT_ISSUES',
  'ASSIGN_ISSUES',
  'ASSIGNABLE_USER',
  'TRANSITION_ISSUES',
  'LINK_ISSUES',
  'ADD_COMMENTS',
  'DELETE_ISSUES',
] as const;

/** GET /rest/api/3/mypermissions for one project. */
export async function jiraPermissions(
  c: Client,
  projectKey: string,
): Promise<Record<string, boolean>> {
  const res = await c.get<{ permissions: Record<string, { havePermission: boolean }> }>(
    `/rest/api/3/mypermissions?projectKey=${encodeURIComponent(projectKey)}&permissions=${JIRA_PERMISSIONS.join(',')}`,
  );
  return Object.fromEntries(
    JIRA_PERMISSIONS.map((p) => [p, res.permissions[p]?.havePermission ?? false]),
  );
}

export interface SeededIssue {
  id: string;
  key: string;
  fields: {
    summary: string;
    labels: string[];
    project: { key: string };
    issuetype: { id: string; hierarchyLevel?: number };
    creator?: { accountId: string };
    reporter?: { accountId: string };
    assignee?: { accountId: string } | null;
    status: { statusCategory: { key: string } };
    duedate?: string | null;
    parent?: { key: string };
    issuelinks?: { outwardIssue?: { key: string }; inwardIssue?: { key: string } }[];
    comment?: {
      total: number;
      comments: { id: string; author: { accountId: string }; body: unknown }[];
    };
  };
}

/** Every issue carrying the seed label in the Northwind projects (POST /rest/api/3/search/jql). */
export async function seededIssues(
  c: Client,
  spec: Spec,
  extraFields: string[] = [],
): Promise<SeededIssue[]> {
  const projects = spec.spaces.jira.map((s) => s.key).join(', ');
  const jql = `project in (${projects}) AND labels = "${spec.seedLabel}" ORDER BY key ASC`;
  const fields = [
    'summary',
    'labels',
    'project',
    'issuetype',
    'creator',
    'reporter',
    'assignee',
    'status',
    'duedate',
    'parent',
    ...extraFields,
  ];
  const out: SeededIssue[] = [];
  let nextPageToken: string | undefined;
  do {
    const page = await c.query<{ issues: SeededIssue[]; nextPageToken?: string; isLast?: boolean }>(
      '/rest/api/3/search/jql',
      { jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) },
    );
    out.push(...page.issues);
    nextPageToken = page.isLast === false ? page.nextPageToken : undefined;
  } while (nextPageToken);
  return out;
}

/** The spec id of a seeded issue or page, from its nw-<id> label. */
export function specIdOf(labels: string[], spec: Spec): string | undefined {
  return labels.find((l) => l.startsWith(spec.idLabelPrefix))?.slice(spec.idLabelPrefix.length);
}

export interface SpaceInfo {
  id: string;
  key: string;
  homepageId: string;
}

/** GET /wiki/api/v2/spaces?keys=… */
export async function confluenceSpace(c: Client, key: string): Promise<SpaceInfo> {
  const res = await c.get<{ results: SpaceInfo[] }>(
    `/wiki/api/v2/spaces?keys=${encodeURIComponent(key)}`,
  );
  const s = res.results[0];
  if (!s) throw new Error(`Confluence space ${key} not found (or not visible to this user)`);
  return s;
}

/** POST /wiki/rest/api/content/{id}/permission/check for the calling user (read | update). */
export async function contentPermission(
  c: Client,
  contentId: string,
  accountId: string,
  operation: 'read' | 'update',
): Promise<boolean> {
  const res = await c.query<{ hasPermission: boolean }>(
    `/wiki/rest/api/content/${contentId}/permission/check`,
    {
      subject: { type: 'user', identifier: accountId },
      operation,
    },
  );
  return res.hasPermission;
}

export interface PageSummary {
  id: string;
  title: string;
  authorId: string;
  version: { number: number; authorId: string };
}

/** Every current page in the space (GET /wiki/api/v2/spaces/{id}/pages, cursor paging). */
export async function spacePages(c: Client, spaceId: string): Promise<PageSummary[]> {
  const out: PageSummary[] = [];
  let path: string | undefined = `/wiki/api/v2/spaces/${spaceId}/pages?limit=250&status=current`;
  while (path) {
    const res: { results: PageSummary[]; _links?: { next?: string } } = await c.get(path);
    out.push(...res.results);
    const next = res._links?.next;
    path = next ? (next.startsWith('/wiki') ? next : `/wiki${next}`) : undefined;
  }
  return out;
}

/** GET /wiki/api/v2/pages/{id}/labels */
export async function pageLabels(c: Client, pageId: string): Promise<string[]> {
  const res = await c.get<{ results: { name: string }[] }>(
    `/wiki/api/v2/pages/${pageId}/labels?limit=250`,
  );
  return res.results.map((l) => l.name);
}

/** GET /wiki/api/v2/pages/{id}/versions — authors of every version. */
export async function pageVersionAuthors(c: Client, pageId: string): Promise<string[]> {
  const res = await c.get<{ results: { authorId: string }[] }>(
    `/wiki/api/v2/pages/${pageId}/versions?limit=250`,
  );
  return res.results.map((v) => v.authorId);
}

export interface FooterComment {
  id: string;
  version: { authorId: string };
  body?: { atlas_doc_format?: { value: string } };
}

/** GET /wiki/api/v2/pages/{id}/footer-comments */
export async function footerComments(c: Client, pageId: string): Promise<FooterComment[]> {
  const res = await c.get<{ results: FooterComment[] }>(
    `/wiki/api/v2/pages/${pageId}/footer-comments?body-format=atlas_doc_format&limit=250`,
  );
  return res.results;
}

/** Seed pages = pages in the space that carry the seed label. */
export async function seededPages(c: Client, spec: Spec, space: SpaceInfo) {
  const pages = await spacePages(c, space.id);
  const out: (PageSummary & { labels: string[] })[] = [];
  for (const p of pages) {
    const labels = await pageLabels(c, p.id);
    if (labels.includes(spec.seedLabel)) out.push({ ...p, labels });
  }
  return out;
}
