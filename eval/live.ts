// Live conditions the fixture does not have, replayed on the fixture for the eval and tests.
import type { Snapshot } from '../src/engine/types';

/**
 * The first live scan (7 Dec, docs/parity.md): scored 4 days after the seed, and without page
 * comments (no Confluence comment scope until Step 4). That put a design doc above PAY-1.
 */
export function liveConditions(snap: Snapshot): Snapshot {
  const pages = new Set(snap.pages.map((p) => p.id));
  const later = new Date(Date.parse(`${snap.meta.referenceDate}T12:00:00Z`) + 4 * 86_400_000);
  return {
    ...snap,
    edges: snap.edges.filter((e) => !(e.type === 'commented' && pages.has(e.targetId))),
    comments: snap.comments.filter((c) => !pages.has(c.targetId)),
    meta: { ...snap.meta, referenceDate: later.toISOString().slice(0, 10) },
  };
}
