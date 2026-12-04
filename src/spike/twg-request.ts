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
import type { GraphQLResponse } from './twg';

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

export type TwgMode = 'explicit' | 'sdk-default' | 'sdk-default+operationName';

/** One request as the user. `explicit` (the default) sets the site query context and operation name. */
export async function twgRequest(
  query: string,
  variables: Record<string, unknown>,
  cloudId: string,
  mode: TwgMode = 'explicit',
): Promise<{ status: number; body: GraphQLResponse }> {
  const op = mode === 'sdk-default' ? undefined : operationNameOf(query);
  const headers = mode === 'explicit' ? { 'X-Query-Context': siteAri(cloudId) } : undefined;
  const res = await api.asUser().requestTeamworkGraph(query, variables, op, undefined, headers);
  const body = (await res.json().catch(() => ({}))) as GraphQLResponse;
  return { status: res.status, body };
}

/** Transport for runCuratedQuery: HTTP errors become GraphQL-style errors. */
export const twgTransport =
  (cloudId: string, mode: TwgMode = 'explicit') =>
  async (query: string, variables: Record<string, unknown>): Promise<GraphQLResponse> => {
    const { status, body } = await twgRequest(query, variables, cloudId, mode);
    return status >= 200 && status < 300
      ? body
      : { errors: [{ message: `HTTP ${status}` }, ...(body.errors ?? [])] };
  };
