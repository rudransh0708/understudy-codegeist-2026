// The live adapters' Forge wiring: every call runs as the current user (D1).
// REST: https://developer.atlassian.com/platform/forge/apis-reference/product-rest-api-reference/
// Jira search:   POST /rest/api/3/search/jql (read:jira-work)
// Jira comments: GET  /rest/api/3/issue/{id}/comment (read:jira-work)
// Confluence v2: GET  /wiki/api/v2/spaces/{id}/pages, /pages/{id}, /pages/{id}/footer-comments
//                (read:page:confluence, read:comment:confluence: the Step 4 upgrade, v6.0.0)
import api, { route } from '@forge/api';
import { adfToText } from './adf';
import { RestGraphSource, type RestApi, type RestResponse } from './rest';
import { twgRequest } from './twg/request';
import { TwgGraphSource } from './twg/source';

async function json<T>(res: {
  status: number;
  json(): Promise<unknown>;
}): Promise<RestResponse<T>> {
  const ok = res.status >= 200 && res.status < 300;
  return { status: res.status, body: ok ? ((await res.json()) as T) : null };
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
export const liveSource = (cloudId: string) =>
  new TwgGraphSource({
    call: (document, variables) => twgRequest(document, variables, cloudId),
    rest: new RestGraphSource(forgeRest),
    cloudId,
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

/** A Confluence page's title and body as ADF, as the user (read:page:confluence). */
export async function pageBody(pageId: string): Promise<{ title: string; adf: unknown }> {
  const res = await forgeRest.page(pageId);
  if (res.status !== 200 || !res.body)
    throw new Error(`Confluence page ${pageId}: HTTP ${res.status}`);
  const value = res.body.body?.atlas_doc_format?.value;
  return { title: res.body.title ?? pageId, adf: value ? (JSON.parse(value) as unknown) : null };
}
