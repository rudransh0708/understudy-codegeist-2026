// The snapshot shape every GraphSource adapter returns (Teamwork Graph, REST, fixture).
// Dates are stored as day offsets from a reference date, so a fixture built today still reads
// "due in 9 days" when it is loaded in January. resolveSnapshot turns offsets into dates.

export type AccountType = 'atlassian' | 'app' | 'customer';
export type ItemKind = 'epic' | 'workItem' | 'page' | 'goal';
export type ItemStatus = 'todo' | 'in_progress' | 'done';
/**
 * The only knowledge signals (rule R8). Space roles, permissions, project leadership,
 * followers/watchers and views are deliberately absent: access and attention are not
 * understanding. Goal updates are context for the brief, not knowledge edges.
 */
export const EDGE_TYPES = ['created', 'assigned', 'edited', 'commented', 'owns'] as const;
export type EdgeType = (typeof EDGE_TYPES)[number];
export type LinkType = 'relates' | 'contributesTo' | 'documents';

export interface GraphPerson {
  id: string;
  name: string;
  /** The engine scores only 'atlassian' accounts; bots and apps are excluded. */
  accountType: AccountType;
  teamIds: string[];
}
export interface GraphTeam {
  id: string;
  name: string;
  memberIds: string[];
  spaceIds: string[];
}
export interface GraphSpace {
  id: string;
  key: string;
  name: string;
  product: 'jira' | 'confluence';
}
export interface GraphItem {
  id: string;
  kind: ItemKind;
  title: string;
  spaceId: string | null;
  parentId: string | null;
  status: ItemStatus;
  /** Day offset from the reference date; null = no due date. */
  dueOffsetDays: number | null;
}
export interface GraphEdge {
  type: EdgeType;
  personId: string;
  itemId: string;
  /** Day offset from the reference date (usually <= 0). */
  atOffsetDays: number;
}
export interface GraphLink {
  type: LinkType;
  fromId: string;
  toId: string;
}
export interface GraphComment {
  id: string;
  itemId: string;
  authorId: string;
  text: string;
  atOffsetDays: number;
}
export interface GraphDecision {
  id: string;
  itemId: string;
  /** Where the decision is recorded: a page (decision item) or a work item (comment). */
  sourceId: string;
  authorId: string;
  what: string;
  why: string;
}

export interface GraphSnapshot {
  version: 1;
  source: 'fixture' | 'teamwork-graph' | 'rest';
  people: GraphPerson[];
  teams: GraphTeam[];
  spaces: GraphSpace[];
  items: GraphItem[];
  edges: GraphEdge[];
  links: GraphLink[];
  comments: GraphComment[];
  decisions: GraphDecision[];
}

export interface ResolvedItem extends GraphItem {
  dueDate: string | null;
}
export interface ResolvedEdge extends GraphEdge {
  at: string;
}
export interface ResolvedSnapshot extends Omit<GraphSnapshot, 'items' | 'edges'> {
  referenceDate: string;
  items: ResolvedItem[];
  edges: ResolvedEdge[];
}

const DAY_MS = 86_400_000;

/** Midnight UTC of `reference` plus `offsetDays`, as YYYY-MM-DD. */
export function offsetToDate(offsetDays: number, reference: Date): string {
  const midnight = Date.UTC(
    reference.getUTCFullYear(),
    reference.getUTCMonth(),
    reference.getUTCDate(),
  );
  return new Date(midnight + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

/** Resolves every offset against `reference` (sample mode passes "now" at install/load time). */
export function resolveSnapshot(snapshot: GraphSnapshot, reference: Date): ResolvedSnapshot {
  return {
    ...snapshot,
    referenceDate: offsetToDate(0, reference),
    items: snapshot.items.map((i) => ({
      ...i,
      dueDate: i.dueOffsetDays === null ? null : offsetToDate(i.dueOffsetDays, reference),
    })),
    edges: snapshot.edges.map((e) => ({ ...e, at: offsetToDate(e.atOffsetDays, reference) })),
  };
}
