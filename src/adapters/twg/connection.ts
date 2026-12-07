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

export async function fetchAll(
  call: GraphCall,
  query: Query,
  input: string,
  meter: Meter,
  failedIds: string[],
): Promise<FetchResult> {
  const nodes: GraphNode[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    if (!meter.fits()) throw new BudgetExhausted();
    meter.count();
    let res: Awaited<ReturnType<GraphCall>>;
    try {
      res = await call(query.document, {
        input,
        first: PAGE_SIZE,
        ...(after && { after }),
        ...query.variables,
      });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    const errors = res.body.errors ?? [];
    if (res.status < 200 || res.status >= 300 || errors.length) {
      failedIds.push(...Object.values(res.ids));
      const msg = errors.map((e) => e.message ?? 'unknown error').join('; ');
      return {
        ok: false,
        error: `${res.status !== 200 ? `HTTP ${res.status} ` : ''}${msg}`.trim(),
      };
    }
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
