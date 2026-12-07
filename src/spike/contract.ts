// Shared resolver contract between the spike pages and their backend.
// Imported by both sides, so it must not import @forge/api or @forge/bridge.
// Type-safe invocations: https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/#type-safe-invocations
import type { ScanStats } from './timed-scan';
import type { CuratedRunResult } from '../adapters/twg/paging';

export interface RunQueryPayload {
  /** CuratedQuery.key */
  key: string;
  inputAri: string;
}

/** What the spike stored under one `spike:` prefix. */
export type SpikeRecords = { key: string; value: unknown }[];

export type Defs = {
  runQuery: (args: RunQueryPayload) => CuratedRunResult;
  /** S1: the whole Northwind team scan in one invocation. */
  timedScan: () => ScanStats;
  /** S2: push one event to the spike queue. */
  pushAsync: () => { jobId: string; pushedAt: string };
  /** S2/S3/S6: read back `spike:<prefix>*` records. */
  readSpike: (args: {
    prefix: 'async' | 'heartbeat' | 'lifecycle' | 'scan' | 'rovo' | 'llm';
  }) => SpikeRecords;
  /** S4: write + read one cached scan in KVS and in Forge SQL. */
  storageTest: () => Record<string, unknown>;
  /** S5: Custom UI table data and a no-op round trip. */
  cuiTable: () => { rows: { space: string; workItems: number }[] };
  cuiPing: () => { at: number };
  /** S8: rows in spike_plans (account ids shortened). */
  spikePlans: () => { id: string; issueKey: string; createdAt: string }[];
  /** S10: one validated handover brief for PAY-1 with Forge LLMs. */
  llmTest: () => Record<string, unknown>;
  /** Blocker probe: the same graph query with the SDK's and an explicit query context. */
  twgProbe: () => Record<string, unknown>;
};
