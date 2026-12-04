// Small typed client for Teamwork Graph curated queries that follows pagination to the end.
// https://developer.atlassian.com/platform/teamwork-graph/curated-queries/#pagination-and-limits
import { buildQueryDocument, labelAlias, type CuratedQuery } from './curated';

/** Curated queries cap `first` at 25; asking for more is an error. */
export const PAGE_SIZE = 25;
const MAX_IDS_PER_TYPE = 25;
/** Labelled nodes kept per run (enough for 151 team members). */
const MAX_NODES = 250;

/** Shape of a GraphQL response body from the Teamwork Graph endpoint. */
export interface GraphQLResponse {
  data?: Record<string, unknown> | null;
  errors?: { message?: string; extensions?: Record<string, unknown> }[];
  extensions?: Record<string, unknown>;
}

/** Sends one GraphQL request. Injected so the paging logic can be unit-tested. */
export type Transport = (
  query: string,
  variables: Record<string, unknown>,
) => Promise<GraphQLResponse>;

export interface RunOptions {
  /** Hard stop so a cursor that never advances can't loop forever. */
  maxPages?: number;
  /** Stop early (marked truncated) to stay inside the 25 s resolver limit. */
  timeBudgetMs?: number;
  now?: () => number;
}

export interface CuratedRunResult {
  query: string;
  rows: number;
  /** Edges whose node came back null (known confluencePageOwners issue). */
  nullNodes: number;
  pages: number;
  /** Pages that returned fewer than PAGE_SIZE rows yet still had hasNextPage: true. */
  shortPagesWithMore: number;
  ms: number;
  truncated: boolean;
  typeCounts: Record<string, number>;
  /** Ids seen per __typename (up to MAX_IDS_PER_TYPE), used to chain into later queries. */
  idsByType: Record<string, string[]>;
  /** Every node with its display label (key, displayName or name), for ground-truth checks. */
  nodes: { type: string; id: string; label: string }[];
  error?: string;
}

interface Edge {
  /** Labels arrive under per-type aliases (label_<Type>), see buildQueryDocument. */
  node: ({ __typename?: string; id?: string } & Record<string, unknown>) | null;
}

interface Connection {
  edges?: Edge[] | null;
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
}

export async function runCuratedQuery(
  transport: Transport,
  q: CuratedQuery,
  inputAri: string,
  { maxPages = 40, timeBudgetMs = 20_000, now = Date.now }: RunOptions = {},
): Promise<CuratedRunResult> {
  const started = now();
  const result: CuratedRunResult = {
    query: q.key,
    rows: 0,
    nullNodes: 0,
    pages: 0,
    shortPagesWithMore: 0,
    ms: 0,
    truncated: false,
    typeCounts: {},
    idsByType: {},
    nodes: [],
  };
  const document = buildQueryDocument(q);
  let after: string | undefined;

  try {
    // Keep paging while hasNextPage is true. A short page does NOT mean the end.
    for (;;) {
      const body = await transport(document, {
        input: inputAri,
        first: PAGE_SIZE,
        after,
        ...(q.since && { since: q.since }),
      });
      result.pages += 1;

      if (body.errors?.length) {
        result.error = body.errors.map((e) => e.message ?? 'unknown error').join('; ');
        break;
      }
      const conn = body.data?.[q.field] as Connection | null | undefined;
      if (!conn) {
        result.error = `No "${q.field}" field in response data`;
        break;
      }

      const edges = conn.edges ?? [];
      tallyEdges(result, edges);
      const hasNext = conn.pageInfo?.hasNextPage === true;
      const cursor = conn.pageInfo?.endCursor ?? undefined;
      console.log(
        `[twg] ${q.key} page ${result.pages}: ${edges.length} rows, hasNextPage=${hasNext}, ` +
          `${now() - started} ms total`,
      );

      if (!hasNext) break;
      if (edges.length < PAGE_SIZE) result.shortPagesWithMore += 1;
      if (!cursor || cursor === after) {
        result.error = 'hasNextPage is true but endCursor is missing or unchanged';
        break;
      }
      if (result.pages >= maxPages || now() - started > timeBudgetMs) {
        result.truncated = true;
        break;
      }
      after = cursor;
    }
  } catch (err) {
    result.error = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  }

  result.ms = now() - started;
  console.log(
    `[twg] ${q.key} done: ${result.rows} rows, ${result.pages} pages, ${result.ms} ms` +
      (result.error ? `, error: ${result.error}` : ''),
  );
  return result;
}

function tallyEdges(result: CuratedRunResult, edges: Edge[]): void {
  for (const edge of edges) {
    result.rows += 1;
    const node = edge?.node;
    if (!node) {
      result.nullNodes += 1;
      continue;
    }
    const type = node.__typename ?? 'unknown';
    result.typeCounts[type] = (result.typeCounts[type] ?? 0) + 1;
    const seen = (result.idsByType[type] ??= []);
    if (node.id && seen.length < MAX_IDS_PER_TYPE && !seen.includes(node.id)) seen.push(node.id);
    if (node.id && result.nodes.length < MAX_NODES)
      result.nodes.push({
        type,
        id: node.id,
        label: labelOf(node, type),
      });
  }
}

function labelOf(node: Record<string, unknown>, type: string): string {
  const value = node[labelAlias(type)];
  return typeof value === 'string' ? value : '';
}
