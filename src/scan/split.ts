// Splits a phase-2 batch into one record per scanned id, so each id is stored as its own row
// (D5) and an incremental rescan can reuse the rows of ids that did not change (D1).
import { emptyLog, workloadPerson, type Details } from '../engine/ports';

/** What phase 2 found for one work item or page. */
export type DetailRow = Omit<Details, 'done' | 'log'>;

export function splitDetails(batch: Details): Map<string, DetailRow> {
  const out = new Map<string, DetailRow>();
  const peopleById = new Map(batch.people.map((p) => [p.id, p]));
  const goalsById = new Map(batch.goals.map((g) => [g.id, g]));
  for (const id of batch.done) {
    // A person's site-wide count (D23): its own row, never reused by an incremental rescan.
    const person = workloadPerson(id);
    if (person) {
      const n = batch.workload?.[person];
      out.set(id, {
        people: [],
        edges: [],
        comments: [],
        goals: [],
        goalLinks: {},
        documents: {},
        ...(n === undefined ? { workloadUnknown: [person] } : { workload: { [person]: n } }),
      });
      continue;
    }
    const goalIds = batch.goalLinks[id] ?? [];
    const goalSet = new Set(goalIds);
    // Goal-owner edges travel with the item that links the goal.
    const edges = batch.edges.filter((e) => e.targetId === id || goalSet.has(e.targetId));
    const comments = batch.comments.filter((c) => c.targetId === id);
    const used = new Set([...edges.map((e) => e.personId), ...comments.map((c) => c.authorId)]);
    out.set(id, {
      people: [...used].flatMap((p) => peopleById.get(p) ?? []),
      edges,
      comments,
      goals: goalIds.flatMap((g) => goalsById.get(g) ?? []),
      goalLinks: goalIds.length ? { [id]: goalIds } : {},
      documents: batch.documents[id] ? { [id]: batch.documents[id] } : {},
      ...(batch.goalsUnknown?.includes(id) && { goalsUnknown: [id] }),
    });
  }
  return out;
}

/** Rows back into the Details shape assembleSnapshot takes (the log is kept in scan state). */
export const rowsToDetails = (rows: Map<string, DetailRow>): Details => {
  const all = [...rows.values()];
  return {
    people: all.flatMap((r) => r.people),
    edges: all.flatMap((r) => r.edges),
    comments: all.flatMap((r) => r.comments),
    goals: all.flatMap((r) => r.goals),
    goalLinks: Object.assign({}, ...all.map((r) => r.goalLinks)),
    documents: Object.assign({}, ...all.map((r) => r.documents)),
    goalsUnknown: all.flatMap((r) => r.goalsUnknown ?? []),
    workload: Object.assign({}, ...all.map((r) => r.workload ?? {})),
    workloadUnknown: all.flatMap((r) => r.workloadUnknown ?? []),
    done: [...rows.keys()],
    log: emptyLog(),
  };
};
