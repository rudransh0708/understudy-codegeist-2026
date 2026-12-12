// The GraphSource port: how the scan gets data, whatever the source. Adapters live in
// src/adapters (Teamwork Graph, REST, fixture). The scan is two-phase (D1):
//
//   1. discover(): one call. Team, members, spaces, work items, pages, people, and the edges
//      that come with the items (creator, assignee, reporter).
//   2. details(): per-item queries (comments, goals, page authors and links), run in batches of
//      at most 90 requests / 12.5 s, each batch a separate user-invoked resolver call. It stops
//      when the budget runs out and reports which ids it finished, so the scan can resume.
import type {
  Comment,
  Edge,
  Fallback,
  Goal,
  Page,
  Person,
  Source,
  Space,
  Team,
  WorkItem,
} from './types';

/** D1 batch limits, whichever comes first. */
export const BATCH_BUDGET = { maxRequests: 90, maxMs: 12_500 } as const;

export interface Budget {
  maxRequests: number;
  maxMs: number;
}

/** Start from a team, or from a Jira space (a project page) whose linked team is looked up. */
export type ScanTarget = ({ teamId: string } | { jiraSpaceId: string; jiraSpaceKey: string }) & {
  /**
   * The last of the UI's tries to start: a graph call still failing after its retries falls back
   * to REST (a degraded scan) instead of asking to wait again.
   */
  lastTry?: boolean;
};

/** What each call cost and what fell back (D3). */
export interface SourceLog {
  requests: number;
  /** Of `requests`, the Teamwork Graph calls (P1). */
  graphRequests?: number;
  fallbacks: Fallback[];
  failedRequestIds: string[];
  /**
   * Failed calls for secondary inputs (goal links, workload): logged for support, but they
   * never make a scan degraded (D14).
   */
  secondaryFailedRequestIds?: string[];
  durationMs: number;
  /** Phase 2: the batch ended early because the server asked us to wait this long (429). */
  waitMs?: number;
}

export interface Discovery {
  teamId: string;
  teams: Team[];
  people: Person[];
  spaces: Space[];
  workItems: WorkItem[];
  pages: Page[];
  edges: Edge[];
  /** Open assigned work items per person, site-wide (R3, D10). Absent → counted in the scan. */
  workload?: Record<string, number>;
  /**
   * People whose site-wide open items phase 2 counts, one resumable id each (D23). Set by graph
   * scans: their counts are site-wide for everyone or "unknown", never the scanned spaces'.
   */
  workloadPeople?: string[];
  /** Pages listed without their body (large teams, D12): phase 2 reads it for their links. */
  pagesWithoutBody?: string[];
  log: SourceLog;
}

export interface Details {
  /** People first seen in this batch (comment authors outside the teams, for example). */
  people: Person[];
  edges: Edge[];
  comments: Comment[];
  goals: Goal[];
  /** Work item id → goal ids. */
  goalLinks: Record<string, string[]>;
  /** Page id → work item ids it documents. */
  documents: Record<string, string[]>;
  /** Work items whose goal links couldn't be read (D14): the job reuses the last good scan's. */
  goalsUnknown?: string[];
  /** Site-wide open items per person, counted in this batch (D23). */
  workload?: Record<string, number>;
  /** People whose site-wide count still failed after its retries: "open items unknown" (D23). */
  workloadUnknown?: string[];
  /** Ids (work items and pages) fully fetched in this call. */
  done: string[];
  log: SourceLog;
}

export interface GraphSource {
  readonly source: Source;
  discover(target: ScanTarget): Promise<Discovery>;
  details(discovery: Discovery, ids: readonly string[], budget: Budget): Promise<Details>;
}

/** Phase 2's id for one person's site-wide open-item count (D23). */
export const workloadId = (personId: string) => `workload:${personId}`;
/** The person behind a workload id, or null for a work item or page id. */
export const workloadPerson = (id: string): string | null =>
  id.startsWith('workload:') ? id.slice('workload:'.length) : null;

/** Ids phase 2 must visit: every work item and page found in phase 1, then the workload counts. */
export const detailIds = (d: Discovery): string[] => [
  ...d.workItems.map((w) => w.id),
  ...d.pages.map((p) => p.id),
  ...(d.workloadPeople ?? []).map(workloadId),
];

export const emptyLog = (): SourceLog => ({
  requests: 0,
  fallbacks: [],
  failedRequestIds: [],
  durationMs: 0,
});

/** Logs a REST use, merging counts for the same kind, signal and reason. */
function addRest(
  log: SourceLog,
  kind: Fallback['kind'],
  signal: string,
  reason: string,
  count: number,
): void {
  const hit = log.fallbacks.find(
    (f) => f.kind === kind && f.signal === signal && f.reason === reason,
  );
  if (hit) hit.count += count;
  else log.fallbacks.push({ kind, signal, reason, count });
}

/** A graph call failed (or the graph was unavailable) and REST, or nothing, stood in. */
export const addFallback = (log: SourceLog, signal: string, reason: string, count = 1) =>
  addRest(log, 'fallback', signal, reason, count);

/** The graph has no such field or query: REST is the only source, not a stand-in. */
export const addSupplement = (log: SourceLog, signal: string, reason: string, count = 1) =>
  addRest(log, 'supplement', signal, reason, count);

export function mergeLogs(logs: readonly SourceLog[]): SourceLog {
  const out = emptyLog();
  for (const l of logs) {
    out.requests += l.requests;
    if (l.graphRequests) out.graphRequests = (out.graphRequests ?? 0) + l.graphRequests;
    out.durationMs += l.durationMs;
    out.failedRequestIds.push(...l.failedRequestIds);
    if (l.secondaryFailedRequestIds?.length)
      (out.secondaryFailedRequestIds ??= []).push(...l.secondaryFailedRequestIds);
    for (const f of l.fallbacks) addRest(out, f.kind, f.signal, f.reason, f.count);
  }
  return out;
}
