// The one place the app calls the Teamwork Graph (blocker diagnosis, Step 1C-ii).
// @forge/api sets `X-Query-Context` from the runtime's `contextAri`, and only when it has one
// (node_modules/@forge/api/out/api/fetch.js, wrapRequestTeamworkGraph). Since v5.0.0 every app
// call fails with "User is not permitted to query this organization". The same query as the user
// in the browser fails that way without `X-Query-Context` and works with the Jira site ARI. So the
// app now sends the site ARI and the operation name explicitly, and records what the SDK would
// have sent.
// requestTeamworkGraph(query, variables, operationName, extensions, headers): @forge/api 8.5.1 typings.
// https://developer.atlassian.com/platform/forge/call-the-teamwork-graph-api/
import api, { __getRuntime } from '@forge/api';
import type { GraphQLResponse } from './paging';

/** Jira site ARI used as the query context, e.g. `ari:cloud:jira::site/<cloudId>`. */
export const siteAri = (cloudId: string) => `ari:cloud:jira::site/${cloudId}`;

/** `query understudy_x(...)` → `understudy_x`. */
export function operationNameOf(query: string): string | undefined {
  return /^\s*query\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(query)?.[1];
}

/** What @forge/api would send as X-Query-Context in this invocation (a site/workspace ARI, not user data). */
export function runtimeContextAri(): string | null {
  try {
    return __getRuntime().contextAri ?? null;
  } catch {
    return null;
  }
}

const ID_KEY = /request.?id|trace.?id/i;
const ID_HEADERS = ['atl-traceid', 'atl-request-id', 'x-trace-id', 'x-request-id', 'x-b3-traceid'];

/**
 * Support identifiers for one graph response: id-like fields in the body `extensions` (top level
 * and per error, one level deep) and in known gateway headers. The exact key names are not
 * documented, so `extensionKeys` lists what was there.
 */
export function requestIdsOf(
  body: GraphQLResponse,
  headers?: { get(name: string): string | null },
): { ids: Record<string, string>; extensionKeys: string[] } {
  const ids: Record<string, string> = {};
  const keys = new Set<string>();
  const scan = (ext: unknown, prefix: string) => {
    if (!ext || typeof ext !== 'object') return;
    for (const [k, v] of Object.entries(ext as Record<string, unknown>)) {
      keys.add(prefix + k);
      if (typeof v === 'string' && ID_KEY.test(k)) ids[prefix + k] = v;
      else if (v && typeof v === 'object')
        for (const [k2, v2] of Object.entries(v as Record<string, unknown>))
          if (typeof v2 === 'string' && ID_KEY.test(k2)) ids[`${prefix}${k}.${k2}`] = v2;
    }
  };
  scan(body.extensions, 'extensions.');
  body.errors?.forEach((e, i) => scan(e.extensions, `errors[${i}].extensions.`));
  for (const h of ID_HEADERS) {
    const v = headers?.get(h);
    if (v) ids[h] = v;
  }
  return { ids, extensionKeys: [...keys].sort() };
}

/** ` [request ids: k=v, …]` for error strings, or '' if none. */
export const idsSuffix = (ids: Record<string, string>) => {
  const parts = Object.entries(ids).map(([k, v]) => `${k}=${v}`);
  return parts.length ? ` [request ids: ${parts.join(', ')}]` : '';
};

export type TwgMode = 'explicit' | 'sdk-default' | 'sdk-default+operationName';

/** One request as the user. `explicit` (the default) sets the site query context and operation name. */
export async function twgRequest(
  query: string,
  variables: Record<string, unknown>,
  cloudId: string,
  mode: TwgMode = 'explicit',
): Promise<{
  status: number;
  body: GraphQLResponse;
  ids: Record<string, string>;
  extensionKeys: string[];
  retryAfter: string | null;
}> {
  const op = mode === 'sdk-default' ? undefined : operationNameOf(query);
  const headers = mode === 'explicit' ? { 'X-Query-Context': siteAri(cloudId) } : undefined;
  const res = await api.asUser().requestTeamworkGraph(query, variables, op, undefined, headers);
  const body = (await res.json().catch(() => ({}))) as GraphQLResponse;
  return {
    status: res.status,
    body,
    ...requestIdsOf(body, res.headers),
    retryAfter: res.headers?.get('retry-after') ?? null,
  };
}

/** Transport for runCuratedQuery: HTTP errors become GraphQL-style errors. */
export const twgTransport =
  (cloudId: string, mode: TwgMode = 'explicit') =>
  async (query: string, variables: Record<string, unknown>): Promise<GraphQLResponse> => {
    const { status, body, ids } = await twgRequest(query, variables, cloudId, mode);
    const errors =
      status >= 200 && status < 300
        ? body.errors
        : [{ message: `HTTP ${status}` }, ...(body.errors ?? [])];
    if (!errors?.length) return body;
    // Every failed call carries its support ids in the error text (Northwind check, scan).
    const [first, ...rest] = errors;
    return {
      ...body,
      errors: [{ ...first, message: `${first?.message ?? ''}${idsSuffix(ids)}` }, ...rest],
    };
  };
