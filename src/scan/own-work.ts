// Understudy's own writes are never knowledge (live 12 Dec, ORB): the handover task it creates
// ("Handover: Offline sync → Lena", ORB-37, a child of ORB-1, assigned to Lena) was read by the
// next scan as Lena's work on ORB-1 and as a sixth open child, and lowered ORB-1's F by itself.
// An item counts as ours only when a stored plan record names it AND Jira still carries the
// handover label on it (a label alone can be typed by anyone); a comment-kind artifact when a
// plan record names the comment AND it carries our marker. Excluded from knowledge, from the
// parent's children, and from everything the engine reads; kept in the assignee's open-item
// count, because it is real work for them.
import { snapshotWorkload } from '../engine/pick';
import { countSources, type Snapshot } from '../engine/types';

/** Plan artifacts, label-verified by the app (src/app/own-artifacts.ts). */
export interface OwnArtifacts {
  issueKeys: string[];
  commentIds: string[];
}

/** What a scan left out as Understudy's own, stored with the report (same ids everywhere). */
export interface OwnWork {
  itemIds: string[];
  commentIds: string[];
}

/** The marker every comment-kind handover carries (jira-artifact.ts). */
export const OWN_COMMENT_MARKER = 'Understudy handover';

export function ownWorkIn(s: Snapshot, a: OwnArtifacts): OwnWork {
  const keys = new Set(a.issueKeys);
  const ids = new Set(a.commentIds);
  return {
    itemIds: s.workItems.filter((w) => w.key && keys.has(w.key)).map((w) => w.id),
    commentIds: s.comments
      .filter((c) => ids.has(c.id) && c.text.includes(OWN_COMMENT_MARKER))
      .map((c) => c.id),
  };
}

export const hasOwnWork = (o: OwnWork | undefined): o is OwnWork =>
  !!o && (o.itemIds.length > 0 || o.commentIds.length > 0);

/** The snapshot without Understudy's own items and comments; open-item counts unchanged. */
export function withoutOwnWork(s: Snapshot, own: OwnWork | undefined): Snapshot {
  if (!hasOwnWork(own)) return s;
  const items = new Set(own.itemIds);
  const ownComments = s.comments.filter((c) => own.commentIds.includes(c.id));
  // A comment's "commented" edge has no comment id: drop one edge per own comment.
  const commentEdges = new Map<string, number>();
  for (const c of ownComments) {
    const k = `${c.authorId}|${c.targetId}|${c.at.slice(0, 10)}`;
    commentEdges.set(k, (commentEdges.get(k) ?? 0) + 1);
  }
  const edges = s.edges.filter((e) => {
    if (items.has(e.targetId)) return false;
    if (e.type !== 'commented') return true;
    const k = `${e.personId}|${e.targetId}|${e.at.slice(0, 10)}`;
    const left = commentEdges.get(k) ?? 0;
    if (!left) return true;
    commentEdges.set(k, left - 1);
    return false;
  });
  return {
    ...s,
    workItems: s.workItems
      .filter((w) => !items.has(w.id))
      .map((w) =>
        w.links.some((l) => items.has(l.targetId))
          ? { ...w, links: w.links.filter((l) => !items.has(l.targetId)) }
          : w,
      ),
    pages: s.pages.map((p) =>
      p.documents.some((d) => items.has(d))
        ? { ...p, documents: p.documents.filter((d) => !items.has(d)) }
        : p,
    ),
    edges,
    comments: s.comments.filter((c) => !items.has(c.targetId) && !own.commentIds.includes(c.id)),
    // Real work for the assignee: the open-item count PICK uses is taken before removal.
    // Site-wide counts already include our task (real work); otherwise count before removing it.
    workload: s.workloadSiteWide
      ? (s.workload ?? {})
      : { ...snapshotWorkload(s), ...(s.workload ?? {}) },
    meta: { ...s.meta, sourceCounts: countSources(edges) },
  };
}
