// The "Data sources" line under the ranking (D3). REST signals are split by why REST was used:
// a supplement is a field or query the Teamwork Graph does not have; a fallback is a graph call
// that failed. The counts themselves are D3's: edges per source, unchanged.
import type { Fallback, SnapshotMeta } from '../engine/types';

const pct = (x: number) => `${Math.round(x * 100)}%`;

export const fallbackCount = (fs: readonly Fallback[]) =>
  fs.filter((f) => f.kind === 'fallback').reduce((n, f) => n + f.count, 0);

export function sourcesLine(meta: SnapshotMeta): string {
  // Consent edges are the app's own records: shown, but outside the graph share (D10).
  const { twg, rest, fixture } = meta.sourceCounts;
  const consent = meta.sourceCounts.consent ?? 0;
  const total = twg + rest + fixture;
  const fallbacks = fallbackCount(meta.fallbacks);
  const restWhy = fallbacks ? 'fields not in the graph, and fallbacks' : 'fields not in the graph';
  const parts = [
    twg && `${twg} graph`,
    rest && `${rest} REST (${restWhy})`,
    fixture && `${fixture} sample data`,
    fixture ? '' : `${fallbacks} ${fallbacks === 1 ? 'fallback' : 'fallbacks'}`,
  ].filter(Boolean);
  const share = total ? ` (graph share ${pct(twg / total)})` : '';
  const pledges = consent ? ` · ${consent} from backups’ consent` : '';
  return `${total} signals: ${parts.join(' · ')}${share}${pledges}`;
}

/** One line per logged REST use: what, how many, and why. */
export const restUseLine = (f: Fallback) =>
  `${f.kind === 'fallback' ? 'Fallback' : 'REST (not in the graph)'} · ${f.signal} (${f.count}): ${f.reason}`;

/** P1: "took 48 s · 61 requests (52 graph, 9 REST)"; older scans and the sample: requests only. */
export function scanCost(meta: SnapshotMeta): string {
  const took =
    meta.scanMs !== undefined ? `took ${Math.max(1, Math.round(meta.scanMs / 1000))} s · ` : '';
  const split =
    meta.graphRequests !== undefined && !meta.sourceCounts.fixture
      ? ` (${meta.graphRequests} graph, ${meta.requests - meta.graphRequests} REST)`
      : '';
  return `${took}${meta.requests} requests${split}`;
}
