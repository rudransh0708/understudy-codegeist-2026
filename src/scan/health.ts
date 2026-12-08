// Is a scan good enough to compare with? A scan is degraded when Teamwork Graph calls failed
// (after retries), or when its graph share fell far below the last good scan's. A degraded scan
// understates what people know (missing goal links, linked pages, edges), so it never replaces
// a good scan and never feeds "F before → after" (compare like with like).
import type { TeamReport } from '../engine/analyze';
import type { Fallback, SnapshotMeta } from '../engine/types';

export const SHARE_DROP = 0.2;

export interface ScanHealth {
  /** Graph edges / all edges from sources (consent excluded); null for the sample. */
  graphShare: number | null;
  failedGraphCalls: number;
  degraded: boolean;
  /** Plain words, e.g. "2 Teamwork Graph calls failed: Permission checks are …". */
  why: string | null;
}

export function graphShare(meta: SnapshotMeta): number | null {
  const { twg, rest, fixture } = meta.sourceCounts;
  if (fixture) return null;
  return twg + rest ? twg / (twg + rest) : 0;
}

const firstFailure = (fs: readonly Fallback[]) =>
  fs.find((f) => f.kind === 'fallback')?.reason.replace(/; .*$/, '');

export function scanHealth(meta: SnapshotMeta, lastGood?: SnapshotMeta | null): ScanHealth {
  const share = graphShare(meta);
  const before = lastGood ? graphShare(lastGood) : null;
  const failed = meta.failedRequestIds.length;
  const reasons: string[] = [];
  if (failed) {
    const what = firstFailure(meta.fallbacks);
    reasons.push(
      `${failed} Teamwork Graph call${failed === 1 ? '' : 's'} failed${what ? `: ${what}` : ''}`,
    );
  }
  if (share !== null && before !== null && before - share >= SHARE_DROP)
    reasons.push(
      `graph share ${Math.round(share * 100)}%, down from ${Math.round(before * 100)}% in the last good scan`,
    );
  return {
    graphShare: share,
    failedGraphCalls: failed,
    degraded: reasons.length > 0,
    why: reasons.length ? reasons.join('; ') : null,
  };
}

/** A degraded report's rows without "before": a drop there is missing data, not cover. */
export const withoutBefore = (r: TeamReport): TeamReport => ({
  ...r,
  ranked: r.ranked.map((row) => ({
    ...row,
    before: undefined,
    docs: row.docs.map((d) => ({ ...d, before: undefined })),
  })),
});
