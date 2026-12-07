// The domain model every GraphSource adapter returns (Teamwork Graph, REST, fixture), and the
// engine reads. Pure data: no Forge imports. Dates are ISO strings (YYYY-MM-DD or full ISO).

/** Where a fact came from (D3). Every edge and fallback carries one. */
export type Source = 'twg' | 'rest' | 'fixture';
export const SOURCES: readonly Source[] = ['twg', 'rest', 'fixture'];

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
  type: EdgeType;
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
  requests: number;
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
  meta: SnapshotMeta;
}

export const emptySourceCounts = (): Record<Source, number> => ({ twg: 0, rest: 0, fixture: 0 });

export function countSources(edges: readonly Edge[]): Record<Source, number> {
  const counts = emptySourceCounts();
  for (const e of edges) counts[e.source] += 1;
  return counts;
}
