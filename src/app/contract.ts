// Resolver contract between the Understudy page (static/ui) and its backend. Imported by both,
// so it must not import @forge/api or @forge/bridge.
// https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/#type-safe-invocations
import type { TeamReport } from '../engine/analyze';
import type { Progress } from '../scan/job';

export type { Progress };

/** Graph-derived scores are labelled stale this long after the scan (D1). */
export const STALE_AFTER_DAYS = 7;

export interface Results {
  project: { id: string; key: string };
  /** The viewer's last finished scan, else the sample report while sample mode is on (D7). */
  report: TeamReport | null;
  sample: boolean;
  /** Rows reused from the previous scan by an incremental rescan. */
  reused: number;
  /** The scan in progress or the last one, so the page can resume it. */
  progress: Progress | null;
  /** ISO date the scores became stale, or null while fresh. */
  staleSince: string | null;
  overloadCap: number;
}

export type Defs = {
  getResults: () => Results;
  /** Phase 1 of a full scan. */
  startScan: () => Progress;
  /** Phase 1 of an incremental scan: refetches only what changed since the last scan. */
  rescan: () => Progress;
  /** One phase-2 batch (≤ 90 requests / 12.5 s). */
  scanBatch: () => Progress;
  saveSettings: (args: { overloadCap: number }) => { overloadCap: number };
};

export function staleSince(fetchedAt: string, now: Date): string | null {
  const t = Date.parse(fetchedAt) + STALE_AFTER_DAYS * 86_400_000;
  return Number.isFinite(t) && now.getTime() >= t ? new Date(t).toISOString().slice(0, 10) : null;
}
