// Tiny builders for hand-made snapshots in engine tests.
import fixture from '../fixtures/northwind.graph.json';
import { FixtureGraphSource } from '../../src/adapters/fixture';
import type { GraphSnapshot } from '../../src/engine/graph';
import type {
  Edge,
  EdgeType,
  Page,
  Person,
  Snapshot,
  Team,
  WorkItem,
} from '../../src/engine/types';
import { emptySourceCounts } from '../../src/engine/types';
import { collectSnapshot } from '../../src/scan/collect';

export const REF = '2026-12-03';

export const person = (
  id: string,
  name = id,
  accountType: Person['accountType'] = 'atlassian',
): Person => ({
  id,
  name,
  accountType,
  teamIds: ['t'],
});

export const item = (id: string, over: Partial<WorkItem> = {}): WorkItem => ({
  id,
  key: null,
  title: id,
  kind: 'epic',
  spaceId: 'S',
  status: 'in_progress',
  priority: null,
  due: null,
  parentId: null,
  links: [],
  goalIds: [],
  updated: null,
  ...over,
});

export const page = (id: string, over: Partial<Page> = {}): Page => ({
  id,
  title: id,
  spaceId: 'W',
  documents: [],
  updated: null,
  ...over,
});

export const edge = (type: EdgeType, personId: string, targetId: string, at = REF): Edge => ({
  type,
  personId,
  targetId,
  at,
  source: 'fixture',
});

export function snapshot(parts: {
  people: Person[];
  workItems?: WorkItem[];
  pages?: Page[];
  edges: Edge[];
  teams?: Team[];
  goals?: Snapshot['goals'];
}): Snapshot {
  const teams = parts.teams ?? [
    { id: 't', name: 'Team', memberIds: parts.people.map((p) => p.id), spaceIds: ['S', 'W'] },
  ];
  return {
    scope: { teamId: teams[0]?.id ?? 't' },
    people: parts.people,
    teams,
    spaces: [
      { id: 'S', key: 'S', name: 'S', product: 'jira' },
      { id: 'W', key: 'W', name: 'W', product: 'confluence' },
    ],
    workItems: parts.workItems ?? [],
    pages: parts.pages ?? [],
    goals: parts.goals ?? [],
    edges: parts.edges,
    comments: [],
    meta: {
      fetchedAt: `${REF}T12:00:00Z`,
      referenceDate: REF,
      sourceCounts: emptySourceCounts(),
      fallbacks: [],
      durationMs: 0,
      failedRequestIds: [],
      requests: 0,
    },
  };
}

/** The Northwind fixture for one team, through the same port and batching as a live scan. */
export async function northwind(teamId: string, reference = new Date(`${REF}T12:00:00Z`)) {
  const src = new FixtureGraphSource(fixture as GraphSnapshot, reference);
  return collectSnapshot(
    src,
    { teamId },
    { fetchedAt: reference.toISOString(), referenceDate: src.referenceDate },
  );
}
