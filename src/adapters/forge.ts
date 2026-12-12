// The live adapters' Forge wiring: every call runs as the current user (D1).
// REST: https://developer.atlassian.com/platform/forge/apis-reference/product-rest-api-reference/
// Jira search:   POST /rest/api/3/search/jql (read:jira-work)
// Jira comments: GET  /rest/api/3/issue/{id}/comment (read:jira-work)
// Confluence v2: GET  /wiki/api/v2/spaces/{id}/pages, /pages/{id}, /pages/{id}/footer-comments
//                (read:page:confluence, read:comment:confluence: the Step 4 upgrade, v6.0.0)
import api, { route } from '@forge/api';
import type { JiraIssueType, JiraPort } from '../app/jira-artifact';
import { adfToText } from './adf';
import { adfValueText, RestGraphSource, type RestApi, type RestResponse } from './rest';
import type { VisibilityPort } from '../app/visibility';
import { twgRequest } from './twg/request';
import type { GoalCache } from './twg/goal-cache';
import { TwgGraphSource } from './twg/source';

async function json<T>(res: {
  status: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
}): Promise<RestResponse<T>> {
  const ok = res.status >= 200 && res.status < 300;
  return {
    status: res.status,
    body: ok ? ((await res.json()) as T) : null,
    ...(res.status === 429 && { retryAfter: res.headers?.get('retry-after') ?? null }),
  };
}

const forgeRest: RestApi = {
  searchJql: async (body) =>
    json(
      await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  issueComments: async (issueId, startAt) =>
    json(
      await api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${issueId}/comment?startAt=${startAt}&maxResults=100`),
    ),
  spacePages: async (spaceId, cursor) =>
    json(
      await api
        .asUser()
        .requestConfluence(
          cursor
            ? route`/wiki/api/v2/spaces/${spaceId}/pages?limit=250&cursor=${cursor}`
            : route`/wiki/api/v2/spaces/${spaceId}/pages?limit=250`,
        ),
    ),
  page: async (pageId) =>
    json(
      await api
        .asUser()
        .requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`),
    ),
  pageComments: async (pageId, cursor) =>
    json(
      await api
        .asUser()
        .requestConfluence(
          cursor
            ? route`/wiki/api/v2/pages/${pageId}/footer-comments?body-format=atlas_doc_format&limit=250&cursor=${cursor}`
            : route`/wiki/api/v2/pages/${pageId}/footer-comments?body-format=atlas_doc_format&limit=250`,
        ),
    ),
};

/** The graph-first source for a live scan, with REST for missing fields and fallbacks (D3). */
export const liveSource = (cloudId: string, goalCache?: GoalCache) =>
  new TwgGraphSource({
    call: (document, variables) => twgRequest(document, variables, cloudId),
    rest: new RestGraphSource(forgeRest),
    cloudId,
    goalCache,
  });

/** A work item's key, project and description, as the user (GET issue, read:jira-work). */
export async function issueBasics(issueKey: string) {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,project`);
  if (!res.ok) throw new Error(`Jira REST GET issue ${issueKey}: HTTP ${res.status}`);
  const body = (await res.json()) as {
    id: string;
    key: string;
    fields: { summary?: string; description?: unknown; project?: { id?: string; key?: string } };
  };
  return {
    id: body.id,
    key: body.key,
    summary: body.fields.summary ?? '',
    description: adfToText(body.fields.description).trim(),
    project: { id: body.fields.project?.id ?? '', key: body.fields.project?.key ?? '' },
  };
}

/** A page's footer comments with plain text, as the user (read:comment:confluence). */
export async function pageCommentTexts(pageId: string): Promise<{ id: string; text: string }[]> {
  const out: { id: string; text: string }[] = [];
  let cursor: string | undefined;
  do {
    const res = await forgeRest.pageComments(pageId, cursor);
    if (res.status !== 200 || !res.body) throw new Error(`Confluence comments: HTTP ${res.status}`);
    for (const c of res.body.results ?? [])
      out.push({ id: c.id, text: adfValueText(c.body?.atlas_doc_format?.value) });
    const next = res.body._links?.next;
    cursor = next
      ? (new URLSearchParams(next.split('?')[1] ?? '').get('cursor') ?? undefined)
      : undefined;
  } while (cursor);
  return out;
}

/** A Jira project's id and key, as the user (GET project, read:jira-work). */
export async function projectBasics(idOrKey: string): Promise<{ id: string; key: string }> {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/${idOrKey}`);
  if (!res.ok) throw new Error(`Jira REST GET project ${idOrKey}: HTTP ${res.status}`);
  const b = (await res.json()) as { id: string; key: string };
  return { id: b.id, key: b.key };
}

/** A Confluence page's title and body as ADF, as the user (read:page:confluence). */
export async function pageBody(pageId: string): Promise<{ title: string; adf: unknown }> {
  const res = await forgeRest.page(pageId);
  if (res.status !== 200 || !res.body)
    throw new Error(`Confluence page ${pageId}: HTTP ${res.status}`);
  const value = res.body.body?.atlas_doc_format?.value;
  return { title: res.body.title ?? pageId, adf: value ? (JSON.parse(value) as unknown) : null };
}

const jiraJson = async <T>(
  res: { ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> },
  what: string,
) => {
  if (!res.ok) {
    // Jira's errorMessages/errors explain refusals (e.g. no Create permission): keep them short.
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`Jira ${what}: HTTP ${res.status}${detail ? ` ${detail}` : ''}`);
  }
  return (await res.json()) as T;
};

/**
 * The handover plan's Jira artifact, as the user (write:jira-work; reads need read:jira-work).
 * https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-post
 * https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-createmeta-projectidorkey-issuetypes-get
 * https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-comments/#api-rest-api-3-issue-issueidorkey-comment-post
 */
export const forgeJira: JiraPort = {
  async item(issueKey) {
    const b = await jiraJson<{
      key: string;
      self: string;
      fields: {
        project: { id: string };
        issuetype: { hierarchyLevel?: number; subtask?: boolean };
      };
    }>(
      await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=issuetype,project`),
      `GET issue ${issueKey}`,
    );
    return {
      key: b.key,
      projectId: b.fields.project.id,
      hierarchyLevel: b.fields.issuetype.hierarchyLevel ?? 0,
      subtask: b.fields.issuetype.subtask ?? false,
      baseUrl: b.self.slice(0, b.self.indexOf('/rest/')),
    };
  },
  async issueTypes(projectId) {
    const b = await jiraJson<{ issueTypes?: JiraIssueType[] }>(
      await api
        .asUser()
        .requestJira(route`/rest/api/3/issue/createmeta/${projectId}/issuetypes?maxResults=200`),
      'GET create metadata',
    );
    return (b.issueTypes ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      subtask: Boolean(t.subtask),
      hierarchyLevel: t.hierarchyLevel ?? 0,
    }));
  },
  async findByLabel(label, openOnly) {
    // Labels come from planLabel/handoverLabel: lowercase letters, digits and hyphens only.
    const res = await forgeRest.searchJql({
      jql: `labels = "${label}"${openOnly ? ' AND statusCategory != Done' : ''} ORDER BY created DESC`,
      fields: ['key'],
      maxResults: 1,
    });
    if (res.status !== 200 || !res.body) throw new Error(`Jira search: HTTP ${res.status}`);
    return (res.body.issues?.[0] as { key?: string } | undefined)?.key ?? null;
  },
  async labelledInProject(projectId) {
    // One search, not one per plan: a deleted key would make `key in (…)` fail as a whole.
    const res = await forgeRest.searchJql({
      jql: `project = ${Number(projectId)} AND labels = "understudy"`,
      fields: ['labels'],
      maxResults: 100,
    });
    if (res.status !== 200 || !res.body) throw new Error(`Jira search: HTTP ${res.status}`);
    const issues = (res.body.issues ?? []) as { key?: string; fields?: { labels?: string[] } }[];
    return Object.fromEntries(
      issues.filter((i) => i.key).map((i) => [i.key as string, i.fields?.labels ?? []]),
    );
  },
  async isOpen(issueKey) {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=status`);
    if (res.status === 404) return false;
    const b = await jiraJson<{ fields: { status?: { statusCategory?: { key?: string } } } }>(
      res,
      `GET issue ${issueKey}`,
    );
    return b.fields.status?.statusCategory?.key !== 'done';
  },
  async createIssue(fields) {
    const b = await jiraJson<{ key: string }>(
      await api.asUser().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }),
      'create issue',
    );
    return b.key;
  },
  async findComment(issueKey, marker) {
    for (let startAt = 0; ; startAt += 100) {
      const res = await forgeRest.issueComments(issueKey, startAt);
      if (res.status !== 200 || !res.body) throw new Error(`Jira comments: HTTP ${res.status}`);
      const page = res.body.comments ?? [];
      const hit = page.find((c) => adfToText(c.body).includes(marker));
      if (hit) return hit.id;
      if (page.length < 100) return null;
    }
  },
  async addComment(issueKey, body) {
    const b = await jiraJson<{ id: string }>(
      await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
      }),
      'add comment',
    );
    return b.id;
  },
};

/** Not shown to this viewer: Jira and Confluence say "no such thing" or "not allowed". */
const DENIED = new Set([400, 403, 404]);

/**
 * D13: what the current user can open, asked as them.
 * Jira: POST /rest/api/3/search/jql, `project = <id>`, fields id only (read:jira-work); returns
 * only issues the user can browse. https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/
 * Confluence: GET /wiki/api/v2/pages?id=… (≤ 250 ids, read:page:confluence); "only pages that the
 * user has permission to view will be returned". https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page/
 */
export const forgeVisibility: VisibilityPort = {
  async issueIdsInProject(projectId) {
    const out = new Set<string>();
    let nextPageToken: string | undefined;
    do {
      const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jql: `project = ${Number(projectId)}`,
          fields: ['id'],
          maxResults: 5000,
          ...(nextPageToken && { nextPageToken }),
        }),
      });
      if (DENIED.has(res.status)) return out;
      if (!res.ok) throw new Error(`Jira search for visibility: HTTP ${res.status}`);
      const body = (await res.json()) as { issues?: { id: string }[]; nextPageToken?: string };
      for (const i of body.issues ?? []) out.add(String(i.id));
      nextPageToken = body.nextPageToken;
    } while (nextPageToken);
    return out;
  },
  async visiblePages(ids) {
    const out = new Set<string>();
    for (let i = 0; i < ids.length; i += 250) {
      const part = ids.slice(i, i + 250).join(',');
      const res = await api
        .asUser()
        .requestConfluence(route`/wiki/api/v2/pages?id=${part}&limit=250`);
      if (DENIED.has(res.status)) continue;
      if (!res.ok) throw new Error(`Confluence pages for visibility: HTTP ${res.status}`);
      const body = (await res.json()) as { results?: { id: string }[] };
      for (const p of body.results ?? []) out.add(String(p.id));
    }
    return out;
  },
};
