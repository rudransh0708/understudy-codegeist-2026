// Pages one curated query to the end (hasNextPage false), counting each request against the
// batch budget and recording support ids of failed calls.
// https://developer.atlassian.com/platform/teamwork-graph/curated-queries/#pagination-and-limits
import { BudgetExhausted, type Meter } from '../meter';
import type { GraphQLResponse } from './paging';
import type { Query } from './queries';

/** One GraphQL request as the user; `ids` are support ids (request_id, trace id). */
export type GraphCall = (
  document: string,
  variables: Record<string, unknown>,
) => Promise<{ status: number; body: GraphQLResponse; ids: Record<string, string> }>;

export type GraphNode = { __typename?: string; id?: string } & Record<string, unknown>;

export type FetchResult = { ok: true; nodes: GraphNode[] } | { ok: false; error: string };

const PAGE_SIZE = 25;
const MAX_PAGES = 40;

/**
 * Retries for transient graph failures: the platform's own message says "Please retry after a
 * short delay" (live, 8 Dec). Each retry counts against the batch budget (D1).
 */
export interface RetryPolicy {
  delaysMs: readonly number[];
  sleep: (ms: number) => Promise<void>;
}
export const DEFAULT_RETRY: RetryPolicy = {
  delaysMs: [500, 1500],
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const TRANSIENT = /temporar|retry|timed? ?out|unavailable|rate limit/i;
export const isTransient = (status: number, message: string) =>
  status === 429 || status >= 500 || TRANSIENT.test(message);

type Attempt =
  | { ok: true; res: Awaited<ReturnType<GraphCall>> }
  | { ok: false; error: string; transient: boolean; ids: string[] };

async function attempt(call: GraphCall, document: string, variables: Record<string, unknown>) {
  let res: Awaited<ReturnType<GraphCall>>;
  try {
    res = await call(document, variables);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return { ok: false, error, transient: TRANSIENT.test(error), ids: [] } satisfies Attempt;
  }
  const errors = res.body.errors ?? [];
  if (res.status >= 200 && res.status < 300 && !errors.length)
    return { ok: true, res } satisfies Attempt;
  const msg = errors.map((e) => e.message ?? 'unknown error').join('; ');
  return {
    ok: false,
    error: `${res.status !== 200 ? `HTTP ${res.status} ` : ''}${msg}`.trim(),
    transient: isTransient(res.status, msg),
    ids: Object.values(res.ids),
  } satisfies Attempt;
}

export async function fetchAll(
  call: GraphCall,
  query: Query,
  input: string,
  meter: Meter,
  failedIds: string[],
  retry: RetryPolicy = DEFAULT_RETRY,
): Promise<FetchResult> {
  const nodes: GraphNode[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const variables = { input, first: PAGE_SIZE, ...(after && { after }), ...query.variables };
    let r: Attempt | undefined;
    for (let i = 0; i <= retry.delaysMs.length; i++) {
      if (i > 0) await retry.sleep(retry.delaysMs[i - 1] ?? 0);
      if (!meter.fits()) throw new BudgetExhausted();
      meter.count();
      r = await attempt(call, query.document, variables);
      if (r.ok || !r.transient) break;
    }
    if (!r) throw new BudgetExhausted();
    // Only the final failure is logged: a call that succeeded on retry did not fail.
    if (!r.ok) {
      failedIds.push(...r.ids);
      return { ok: false, error: r.error };
    }
    const res = r.res;
    const conn = res.body.data?.[query.field] as
      | {
          edges?: { node?: GraphNode | null }[] | null;
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        }
      | null
      | undefined;
    if (!conn) return { ok: false, error: `no "${query.field}" in the response` };
    for (const e of conn.edges ?? []) if (e?.node) nodes.push(e.node);
    const next = conn.pageInfo?.endCursor ?? undefined;
    if (!conn.pageInfo?.hasNextPage) return { ok: true, nodes };
    if (!next || next === after) return { ok: false, error: 'hasNextPage without a new endCursor' };
    after = next;
  }
  return { ok: false, error: `more than ${MAX_PAGES} pages` };
}
