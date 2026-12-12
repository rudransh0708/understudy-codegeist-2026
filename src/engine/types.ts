// The domain model every GraphSource adapter returns (Teamwork Graph, REST, fixture), and the
// engine reads. Pure data: no Forge imports. Dates are ISO strings (YYYY-MM-DD or full ISO).

/**
 * Where a fact came from (D3). Every edge carries one. `consent` marks the app's own records (a
 * pledged or trained backup, D10): counted on their own, never in the graph share.
 */
export type Source = 'twg' | 'rest' | 'fixture' | 'consent';
export const SOURCES: readonly Source[] = ['twg', 'rest', 'fixture', 'consent'];

export type AccountType = 'atlassian' | 'app' | 'customer';
export type StatusCategory = 'todo' | 'in_progress' | 'done';
export type Priority = 'highest' | 'high' | 'medium' | 'low' | 'lowest';

/**
 * The only knowledge signals (rule R8). Space roles, permissions, project leadership,
 * followers/watchers, views and goal updates are deliberately absent: access and attention are
 * not understanding. `owns` on a goal is the goal owner; on a page it is the page owner.
 */
export const EDGE_TYPES = [
  'owns',
  'created',
  'assigned',
  'edited',
  'commented',
  'reported',
] as const;
export type EdgeType = (typeof EDGE_TYPES)[number];

/**
 * Consent edges (D10): recorded by the app, not observed in Jira or Confluence. A pledged backup
 * adds a little knowledge weight and a trained one (learn-by-doing plan done) adds more, so a
 * backup visibly lowers K. They are kept apart from EDGE_TYPES, which stays the R8 list.
 */
export const CONSENT_EDGE_TYPES = ['pledged', 'trained'] as const;
export type ConsentEdgeType = (typeof CONSENT_EDGE_TYPES)[number];

export interface Person {
  id: string;
  name: string;
  /** Only 'atlassian' accounts are people; bots and apps are excluded from scoring. */
  accountType: AccountType;
  teamIds: string[];
}

export interface Team {
  id: string;
  name: string;
  memberIds: string[];
  spaceIds: string[];
}

export interface Space {
  id: string;
  key: string;
  name: string;
  product: 'jira' | 'confluence';
}

export type WorkItemLinkType = 'blocks' | 'relates';

export interface WorkItem {
  id: string;
  /** Jira key (PAY-1). Null in the fixture, which has stable ids instead. */
  key: string | null;
  title: string;
  kind: 'epic' | 'workItem';
  spaceId: string;
  status: StatusCategory;
  priority: Priority | null;
  /** YYYY-MM-DD or null. */
  due: string | null;
  parentId: string | null;
  /** Outward links from this item. `blocks` means this item blocks the target. */
  links: { type: WorkItemLinkType; targetId: string }[];
  goalIds: string[];
  /** Last update (ISO), used by the incremental rescan. Null when unknown. */
  updated: string | null;
}

export interface Page {
  id: string;
  title: string;
  spaceId: string;
  /** Work items this page documents (a link to the item in the page). */
  documents: string[];
  updated: string | null;
}

export interface Goal {
  id: string;
  name: string;
}

export interface Edge {
  type: EdgeType | ConsentEdgeType;
  personId: string;
  /** A WorkItem, Page or Goal id. */
  targetId: string;
  /** ISO date of the activity. */
  at: string;
  source: Source;
}

export interface Comment {
  id: string;
  targetId: string;
  authorId: string;
  text: string;
  at: string;
  source: Source;
}

/** One logged REST fallback (D3): which signal, why, and for how many objects. */
/**
 * A REST use, logged with its reason (D3). `fallback`: a graph call failed and REST stood in.
 * `supplement`: the graph has no such field or query, so REST is the only source. Both count as
 * REST signals in `sourceCounts`; only fallbacks say anything about graph reliability.
 */
export interface Fallback {
  kind: 'fallback' | 'supplement';
  signal: string;
  reason: string;
  count: number;
}

export interface SnapshotMeta {
  fetchedAt: string;
  /** "Today" for the engine: due-date and recency maths are relative to it. */
  referenceDate: string;
  /** Number of edges per source: the share that came from the graph is quoted, not claimed. */
  sourceCounts: Record<Source, number>;
  fallbacks: Fallback[];
  durationMs: number;
  /** Request/trace ids of failed graph calls, for support tickets. */
  failedRequestIds: string[];
  /** Failed calls for secondary inputs (goals, workload): logged, never degrading (D14). */
  secondaryFailedRequestIds?: string[];
  /**
   * Goal links that couldn't be refreshed in this scan (D14): `reused` came from the last good
   * scan, the rest count as not goal-linked. Absent when every lookup worked.
   */
  goalsNotRefreshed?: { items: number; reused: number };
  requests: number;
  /** Of `requests`, how many were Teamwork Graph calls; the rest were REST (P1). */
  graphRequests?: number;
  /** Wall time from "Scan" to done, in ms (P1); absent on scans stored before it. */
  scanMs?: number;
}

/** Everything the engine needs for one team scope. */
export interface Snapshot {
  scope: { teamId: string };
  people: Person[];
  teams: Team[];
  spaces: Space[];
  workItems: WorkItem[];
  pages: Page[];
  goals: Goal[];
  edges: Edge[];
  comments: Comment[];
  /** Open assigned work items per person, site-wide (PICK, R3). Absent → counted in the scan. */
  workload?: Record<string, number>;
  /**
   * D23: the counts are site-wide only. Anyone without one is "open items unknown", never
   * counted in the scanned spaces instead (one scan never mixes the two). Unset on scans stored
   * before D23 and on REST-only scans, which count in the scanned spaces for everyone.
   */
  workloadSiteWide?: boolean;
  meta: SnapshotMeta;
}

export const emptySourceCounts = (): Record<Source, number> => ({
  twg: 0,
  rest: 0,
  fixture: 0,
  consent: 0,
});

export function countSources(edges: readonly Edge[]): Record<Source, number> {
  const counts = emptySourceCounts();
  for (const e of edges) counts[e.source] += 1;
  return counts;
}
