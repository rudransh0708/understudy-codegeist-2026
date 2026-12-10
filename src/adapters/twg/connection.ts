// Pages one curated query to the end (hasNextPage false), counting each request against the
// batch budget and recording support ids of failed calls.
// https://developer.atlassian.com/platform/teamwork-graph/curated-queries/#pagination-and-limits
import { BudgetExhausted, RateLimited, type Meter } from '../meter';
import type { GraphQLResponse } from './paging';
import {
  classify,
  defaultPolicy,
  fitsWait,
  hintedDelayMs,
  retryAfterMs,
  type CallPolicy,
  type Failure,
} from './pacing';
import type { Query } from './queries';

/** One GraphQL request as the user; `ids` are support ids (request_id, trace id). */
export type GraphCall = (
  document: string,
  variables: Record<string, unknown>,
) => Promise<{
  status: number;
  body: GraphQLResponse;
  ids: Record<string, string>;
  /** The Retry-After header, when the gateway sends one. */
  retryAfter?: string | null;
}>;

export type GraphNode = { __typename?: string; id?: string } & Record<string, unknown>;

export type FetchResult =
  | { ok: true; nodes: GraphNode[] }
  /** `overflow`: more pages than the caller allowed (a size limit, not a failed request). */
  | { ok: false; error: string; overflow?: boolean };

const PAGE_SIZE = 25;
const MAX_PAGES = 40;

type Attempt =
  | { ok: true; res: Awaited<ReturnType<GraphCall>> }
  | { ok: false; error: string; failure: Failure; ids: string[]; retryAfter?: number };

async function attempt(call: GraphCall, document: string, variables: Record<string, unknown>) {
  let res: Awaited<ReturnType<GraphCall>>;
  try {
    res = await call(document, variables);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return { ok: false, error, failure: classify(0, error), ids: [] } satisfies Attempt;
  }
  const errors = res.body.errors ?? [];
  if (res.status >= 200 && res.status < 300 && !errors.length)
    return { ok: true, res } satisfies Attempt;
  const msg = errors.map((e) => e.message ?? 'unknown error').join('; ');
  return {
    ok: false,
    error: `${res.status !== 200 ? `HTTP ${res.status} ` : ''}${msg}`.trim(),
    failure: classify(
      res.status,
      msg,
      errors.map((e) => e.extensions ?? {}),
    ),
    ids: Object.values(res.ids),
    retryAfter: retryAfterMs(res.retryAfter) ?? hintedDelayMs(msg),
  } satisfies Attempt;
}

/** The wait before retry `i` (0-based), or undefined when there are no retries left. */
function backoff(r: Extract<Attempt, { ok: false }>, i: number, policy: CallPolicy) {
  if (r.failure === 'permanent') return undefined;
  const plan = r.failure === 'rate-limit' ? policy.rateLimitMs : policy.transientMs;
  const base = plan[i];
  if (base === undefined) return undefined;
  // The server's Retry-After wins over our schedule, but never shorter than it.
  return r.retryAfter !== undefined
    ? Math.max(r.retryAfter, base)
    : Math.round(base * policy.jitter());
}

export async function fetchAll(
  call: GraphCall,
  query: Query,
  input: string,
  meter: Meter,
  failedIds: string[],
  policy: CallPolicy = defaultPolicy('split'),
  minGapMs = 0,
  maxPages = MAX_PAGES,
): Promise<FetchResult> {
  const nodes: GraphNode[] = [];
  let after: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const variables = { input, first: PAGE_SIZE, ...(after && { after }), ...query.variables };
    let r: Attempt | undefined;
    for (let i = 0; ; i++) {
      const gap = policy.pacer.due(minGapMs);
      if (gap > 0) {
        if (!fitsWait(meter, gap)) {
          // The gap only grows after rate limits: the server is asking us to slow down.
          if (policy.pacer.gapMs > 0) meter.askedToWait(gap);
          throw new BudgetExhausted();
        }
        await policy.sleep(gap);
      }
      if (!meter.fits()) throw new BudgetExhausted();
      meter.count(1, true);
      policy.pacer.sent();
      r = await attempt(call, query.document, variables);
      if (r.ok) {
        policy.pacer.succeeded();
        break;
      }
      if (r.failure === 'rate-limit') policy.pacer.rateLimited();
      const wait = backoff(r, i, policy);
      if (wait === undefined) break;
      if (!fitsWait(meter, wait)) {
        // No room to wait in this call: end the batch so the rest runs in the next one, or (in
        // discovery, which can't be resumed) fail just this query.
        // A transient failure is a wait like a 429: the batch is pending progress, not empty.
        if (policy.onNoRoom === 'split') {
          meter.askedToWait(wait);
          throw new BudgetExhausted();
        }
        if (policy.onNoRoom === 'wait') throw new RateLimited(wait);
        r = { ...r, error: `${r.error} (no time left in this call to wait ${wait} ms)` };
        break;
      }
      await policy.sleep(wait);
    }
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
  return { ok: false, error: `more than ${maxPages} pages`, overflow: true };
}
