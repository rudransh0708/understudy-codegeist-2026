// Assembles phase 1 and every phase-2 batch into one Snapshot for the engine.
import { mergeLogs, type Details, type Discovery } from './ports';
import { countSources, type Edge, type Snapshot } from './types';

const edgeKey = (e: Edge) => `${e.type}|${e.personId}|${e.targetId}|${e.at}`;

export function assembleSnapshot(
  discovery: Discovery,
  batches: readonly Details[],
  at: { fetchedAt: string; referenceDate: string },
): Snapshot {
  const goalLinks = new Map<string, Set<string>>();
  const documents = new Map<string, Set<string>>();
  for (const b of batches) {
    for (const [id, goals] of Object.entries(b.goalLinks))
      goalLinks.set(id, new Set([...(goalLinks.get(id) ?? []), ...goals]));
    for (const [id, items] of Object.entries(b.documents))
      documents.set(id, new Set([...(documents.get(id) ?? []), ...items]));
  }
  // The same fact can arrive twice (a retried batch): keep the first.
  const edges = new Map<string, Edge>();
  for (const e of [...discovery.edges, ...batches.flatMap((b) => b.edges)])
    if (!edges.has(edgeKey(e))) edges.set(edgeKey(e), e);
  const comments = new Map(batches.flatMap((b) => b.comments).map((c) => [c.id, c]));
  const goals = new Map(batches.flatMap((b) => b.goals).map((g) => [g.id, g]));
  const log = mergeLogs([discovery.log, ...batches.map((b) => b.log)]);
  const edgeList = [...edges.values()];

  const people = new Map(discovery.people.map((p) => [p.id, p]));
  for (const p of batches.flatMap((b) => b.people)) if (!people.has(p.id)) people.set(p.id, p);

  return {
    scope: { teamId: discovery.teamId },
    people: [...people.values()],
    teams: discovery.teams,
    spaces: discovery.spaces,
    workItems: discovery.workItems.map((w) => ({
      ...w,
      goalIds: [...new Set([...w.goalIds, ...(goalLinks.get(w.id) ?? [])])].sort(),
    })),
    pages: discovery.pages.map((p) => ({
      ...p,
      documents: [...new Set([...p.documents, ...(documents.get(p.id) ?? [])])].sort(),
    })),
    goals: [...goals.values()],
    edges: edgeList,
    comments: [...comments.values()],
    ...workloadOf(discovery, batches),
    meta: {
      fetchedAt: at.fetchedAt,
      referenceDate: at.referenceDate,
      sourceCounts: countSources(edgeList),
      fallbacks: log.fallbacks,
      durationMs: log.durationMs,
      failedRequestIds: [...new Set(log.failedRequestIds)],
      ...(log.secondaryFailedRequestIds?.length && {
        secondaryFailedRequestIds: [...new Set(log.secondaryFailedRequestIds)],
      }),
      requests: log.requests,
      graphRequests: log.graphRequests ?? 0,
    },
  };
}

/** Site-wide counts from phase 1 (scans before D23) and from phase-2 batches (D23). */
function workloadOf(discovery: Discovery, batches: readonly Details[]): Partial<Snapshot> {
  const counted = Object.assign({}, discovery.workload, ...batches.map((b) => b.workload ?? {}));
  const siteWide = discovery.workloadPeople !== undefined;
  if (!siteWide && !discovery.workload) return {};
  return { workload: counted, ...(siteWide && { workloadSiteWide: true }) };
}
