// Shared resolver contract between the spike page and its backend.
// Imported by both sides, so it must not import @forge/api or @forge/bridge.
// Type-safe invocations: https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/#type-safe-invocations

export interface PingResponse {
  ok: true;
  serverTime: string;
}

export type Defs = {
  ping: () => PingResponse;
};
