// Shared resolver contract between the spike page and its backend.
// Imported by both sides, so it must not import @forge/api or @forge/bridge.
// Type-safe invocations: https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/#type-safe-invocations
import type { CuratedRunResult } from './twg';

export interface RunQueryPayload {
  /** CuratedQuery.key */
  key: string;
  inputAri: string;
}

export type Defs = {
  runQuery: (args: RunQueryPayload) => CuratedRunResult;
};
