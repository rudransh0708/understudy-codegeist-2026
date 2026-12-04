import api from '@forge/api';
import { makeResolver } from '@forge/resolver';
import { pushSpikeEvent } from './async';
import type { Defs } from './contract';
import { findCuratedQuery } from './curated';
import { llmTest } from './llm-test';
import { NORTHWIND_EXPECTED, NORTHWIND_SITE } from './northwind-expected';
import { listSpikePlans } from './rovo-actions';
import { readSpikeKeys, storageTest } from './storage';
import { timedScan } from './timed-scan';
import {
  runCuratedQuery,
  type CuratedRunResult,
  type GraphQLResponse,
  type Transport,
} from './twg';

// The Teamwork Graph API only runs as the current user; apps cannot call it as the app.
// https://developer.atlassian.com/platform/forge/call-the-teamwork-graph-api/
const asUserTransport: Transport = async (query, variables) => {
  const res = await api.asUser().requestTeamworkGraph(query, variables);
  const body = (await res.json().catch(() => ({}))) as GraphQLResponse;
  if (!res.ok) {
    return { errors: [{ message: `HTTP ${res.status}` }, ...(body.errors ?? [])] };
  }
  return body;
};

const empty = (query: string, error: string): CuratedRunResult => ({
  query,
  rows: 0,
  nullNodes: 0,
  pages: 0,
  shortPagesWithMore: 0,
  ms: 0,
  truncated: false,
  typeCounts: {},
  idsByType: {},
  nodes: [],
  error,
});

const runByKey = (key: string, inputAri: string, timeBudgetMs?: number) => {
  const q = findCuratedQuery(key);
  if (!q || !inputAri)
    return Promise.resolve(empty(key, q ? 'No input ARI' : `Unknown query key "${key}"`));
  return runCuratedQuery(asUserTransport, q, inputAri, timeBudgetMs ? { timeBudgetMs } : {});
};

// Resolver context carries cloudId and accountId:
// https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/
export const handler = makeResolver<Defs>({
  // One invocation runs one query against one input (Step 1A/1B pages).
  runQuery: ({ payload }) => runByKey(payload.key, payload.inputAri),

  // S1: everything in ONE invocation, against the 25 s resolver limit.
  timedScan: ({ context }) =>
    timedScan(runByKey, {
      cloudId: String(context.cloudId),
      projectIds: Object.values(NORTHWIND_SITE.projects),
      pageIds: Object.values(NORTHWIND_SITE.pages).map((p) => p.id),
      teamNames: NORTHWIND_EXPECTED.teams.map((t) => t.name),
    }),

  pushAsync: ({ context }) => pushSpikeEvent(context.accountId as string | undefined),
  readSpike: ({ payload }) => readSpikeKeys(payload.prefix),
  storageTest: () => storageTest(),

  cuiTable: () => ({
    rows: Object.entries(NORTHWIND_EXPECTED.spaceWorkItems).map(([space, keys]) => ({
      space,
      workItems: keys.length,
    })),
  }),
  cuiPing: () => ({ at: Date.now() }),

  spikePlans: () => listSpikePlans(),
  llmTest: ({ context }) => llmTest(String(context.cloudId)),
});
