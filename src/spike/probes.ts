// "Which identity can this invocation use?" probes for the S2 consumer and the S3 scheduled
// trigger. Each probe returns ok/status/ms only, never a body.
import api, { route } from '@forge/api';
import { findCuratedQuery } from './curated';
import { runCuratedQuery, type GraphQLResponse } from './twg';
import { elapsed, type Probe } from './spike-keys';
import { NORTHWIND_SITE } from './northwind-expected';

const message = (err: unknown) =>
  err instanceof Error ? `${err.name}: ${err.message}` : String(err);

/**
 * One page of jiraSpaceWorkItems for PAY, as the user. The Teamwork Graph is asUser only
 * (https://developer.atlassian.com/platform/forge/call-the-teamwork-graph-api/), so outside a
 * user invocation this is expected to fail; the spike records how.
 */
export async function probeGraphAsUser(cloudId: string | undefined): Promise<Probe> {
  const start = Date.now();
  const q = findCuratedQuery('jiraSpaceWorkItems');
  if (!cloudId || !q) return { ok: false, ms: 0, error: 'no cloudId in context' };
  try {
    const r = await runCuratedQuery(
      async (query, variables) => {
        const res = await api.asUser().requestTeamworkGraph(query, variables);
        const body = (await res.json().catch(() => ({}))) as GraphQLResponse;
        return res.ok
          ? body
          : { errors: [{ message: `HTTP ${res.status}` }, ...(body.errors ?? [])] };
      },
      q,
      `ari:cloud:jira:${cloudId}:project/${NORTHWIND_SITE.projects.PAY}`,
      { maxPages: 1 },
    );
    return { ok: !r.error, ms: elapsed(start), rows: r.rows, ...(r.error && { error: r.error }) };
  } catch (err) {
    return { ok: false, ms: elapsed(start), error: message(err) };
  }
}

/**
 * GET /rest/api/3/serverInfo as the app: needs no OAuth scope (checked with the forge MCP
 * get-api-required-scopes tool), so it isolates "does asApp() work here?".
 */
export async function probeRestAsApp(): Promise<Probe> {
  const start = Date.now();
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`);
    return { ok: res.ok, ms: elapsed(start), status: res.status };
  } catch (err) {
    return { ok: false, ms: elapsed(start), error: message(err) };
  }
}
