import api from '@forge/api';
import { makeResolver } from '@forge/resolver';
import type { Defs } from './contract';
import { findCuratedQuery } from './curated';
import { runCuratedQuery, type GraphQLResponse, type Transport } from './twg';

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

// One invocation runs one query against one input, so "Run all" stays inside the 25 s
// resolver limit (https://developer.atlassian.com/platform/forge/limits-invocation/).
export const handler = makeResolver<Defs>({
  runQuery: async ({ payload }) => {
    const q = findCuratedQuery(payload.key);
    if (!q || !payload.inputAri) {
      return {
        query: payload.key,
        rows: 0,
        nullNodes: 0,
        pages: 0,
        shortPagesWithMore: 0,
        ms: 0,
        truncated: false,
        typeCounts: {},
        idsByType: {},
        nodes: [],
        error: q ? 'No input ARI' : `Unknown query key "${payload.key}"`,
      };
    }
    return runCuratedQuery(asUserTransport, q, payload.inputAri);
  },
});
