// Blocker probe: the proven PAY-1 comments query, sent three ways in ONE invocation, plus the
// context ARI the SDK would use. Separates "client sends the wrong/no query context" from
// "the app's grant is missing" (which would fail in every mode).
import { buildQueryDocument, findCuratedQuery } from '../adapters/twg/curated';
import { NORTHWIND_SITE } from './northwind-expected';
import { elapsed } from './spike-keys';
import { runtimeContextAri, siteAri, twgRequest, type TwgMode } from '../adapters/twg/request';

export async function twgContextProbe(cloudId: string, installContext: string | undefined) {
  const q = findCuratedQuery('jiraWorkItemComments_P3650D');
  const issueId = NORTHWIND_SITE.issues['billing-retries']?.id;
  const out: Record<string, unknown> = {
    at: new Date().toISOString(),
    runtimeContextAri: runtimeContextAri(),
    installContext: installContext ?? null,
    explicitContextAri: siteAri(cloudId),
  };
  if (!q || !issueId) return { ...out, error: 'proven query or PAY-1 id missing' };
  const variables = {
    input: `ari:cloud:jira:${cloudId}:issue/${issueId}`,
    first: 25,
    since: 'P3650D',
  };
  const modes: TwgMode[] = ['sdk-default', 'sdk-default+operationName', 'explicit'];
  out.modes = [];
  for (const mode of modes) {
    const start = Date.now();
    try {
      const { status, body, ids, extensionKeys } = await twgRequest(
        buildQueryDocument(q),
        variables,
        cloudId,
        mode,
      );
      const edges = (body.data?.jiraWorkItemComments as { edges?: unknown[] } | undefined)?.edges;
      (out.modes as unknown[]).push({
        mode,
        status,
        ms: elapsed(start),
        rows: edges?.length ?? 0,
        ids,
        extensionKeys,
        ok: status === 200 && !body.errors?.length,
        ...(body.errors?.length && {
          error: body.errors
            .map((e) => e.message)
            .join('; ')
            .slice(0, 300),
        }),
      });
    } catch (err) {
      (out.modes as unknown[]).push({
        mode,
        ok: false,
        ms: elapsed(start),
        error: String(err).slice(0, 300),
      });
    }
  }
  return out;
}
