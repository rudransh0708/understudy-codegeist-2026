// Resolver contract between the Understudy page (static/ui) and its backend. Imported by both,
// so it must not import @forge/api or @forge/bridge.
// https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/#type-safe-invocations
import type { TeamReport } from '../engine/analyze';
import type { Coverage } from '../engine/coverage';
import type { Candidate, ConsentState } from '../engine/pick';
import type { ScanHealth } from '../scan/health';
import type { DegradedRun, Progress } from '../scan/job';
import type {
  AbsenceRequest,
  AbsenceView,
  ConsentRecord,
  IssueItem,
  PageBadge,
  PickView,
  Plan,
  PlanListing,
  PlanResult,
  StoredBrief,
} from './handover';

/** Said wherever a viewer's results leave out work they can't open: never a count (D13). */
export const LEFT_OUT = 'Some items you can’t open are left out.';

export type {
  Candidate,
  AbsenceRequest,
  AbsenceView,
  ConsentRecord,
  ConsentState,
  DegradedRun,
  IssueItem,
  PageBadge,
  PickView,
  Plan,
  PlanListing,
  PlanResult,
  Progress,
  ScanHealth,
  StoredBrief,
};

/** Graph-derived scores are labelled stale this long after the scan (D1). */
export const STALE_AFTER_DAYS = 7;

export interface Results {
  project: { id: string; key: string };
  /**
   * The viewer's own scan; else the project's newest scan by a colleague, filtered to what the
   * viewer can open (D13); else, or when asked, the Northwind sample (D7).
   */
  report: TeamReport | null;
  sample: boolean;
  /** Whose scan is shown. */
  source: 'own' | 'shared' | 'sample';
  /** The project has a real scan (anyone's): "View sample" can switch back to it. */
  hasScan: boolean;
  /** The shown scan has items this viewer can't open: removed, and never counted (D13). */
  someHidden: boolean;
  /** The viewer has their own scan of this project. */
  hasOwnScan: boolean;
  /** Rows reused from the previous scan by an incremental rescan. */
  reused: number;
  /** The scan in progress or the last one, so the page can resume it. */
  progress: Progress | null;
  /** ISO date the scores became stale, or null while fresh. */
  staleSince: string | null;
  overloadCap: number;
  /** The shown scan's health; a degraded scan shows a banner and no "before → after". */
  health: ScanHealth | null;
  /** A later degraded scan that did not replace the shown (last good) one. */
  degradedRun: DegradedRun | null;
}

export type Defs = {
  getResults: (args: { sample?: boolean }) => Results;
  /** Phase 1 of a full scan. `lastTry`: degrade rather than ask to wait again. */
  startScan: (args: { lastTry?: boolean }) => Progress;
  /** Phase 1 of an incremental scan: refetches only what changed since the last scan. */
  rescan: (args: { lastTry?: boolean }) => Progress;
  /** One phase-2 batch (≤ 90 requests / 12.5 s). */
  scanBatch: () => Progress;
  saveSettings: (args: { overloadCap: number }) => { overloadCap: number };
  /** One ranked item: its understudies (live consent applied), plans and latest brief. */
  getItem: (args: { unitId: string }) => PickView;
  /** A lead asks a suggested candidate (or, with `manual`, anyone in the team) to be the backup. */
  askBackup: (args: {
    unitId: string;
    personId: string;
    /** From the absence simulator: the absence whose backup this is. */
    absence?: AbsenceRequest;
    /** "Ask someone else"; over capacity needs acceptOverCapacity (the second confirm). */
    manual?: { acceptOverCapacity?: boolean };
  }) => ConsentRecord;
  /** "Ask someone else": team members who may be picked (never knowers or people out). */
  backupOptions: (args: { unitId: string; absence?: AbsenceRequest }) => {
    id: string;
    name: string;
  }[];
  /** One hand-picked person, evaluated: proximity, workload, new to this work, plan. */
  evaluateBackup: (args: {
    unitId: string;
    personId: string;
    absence?: AbsenceRequest;
  }) => Candidate;
  /** Backup requests addressed to the viewer, any project. */
  myRequests: () => ConsentRecord[];
  /** The viewer answers their own request: pledged, declined, or trained (plan done). */
  answerRequest: (args: {
    projectId: string;
    unitId: string;
    answer: ConsentState;
  }) => ConsentRecord;
  /** DRAFT: a cited brief, reused while its sources are unchanged. */
  generateBrief: (args: { unitId: string }) => StoredBrief & { cached: boolean };
  /** The one write, after the user confirms. Idempotent per item, backup and day (D5). */
  createPlan: (args: {
    unitId: string;
    backupAccountId: string;
    /** Only for a hand-picked backup over capacity, after the extra confirm. */
    acceptOverCapacity?: boolean;
  }) => PlanResult;
  /** Writes a plan's Jira item again after a failure; never a second one. */
  retryJira: (args: { planId: string }) => PlanResult;
  /** "If these people are out from → to, what stalls?" On the last good scan; read-only. */
  simulateAbsence: (args: AbsenceRequest) => AbsenceView;
  /** The project's handover plans with the backup's progress. */
  listPlans: () => PlanListing[];
  /** D15: the team coverage line for the shown scan (or the sample's own numbers). */
  getCoverage: (args: { sample?: boolean }) => Coverage;
  /** The Jira issue panel: this issue's item from the viewer's last good scan. */
  getIssueItem: () => IssueItem;
  /** The Confluence byline popup for this page. */
  getPageBadge: () => PageBadge;
};

export function staleSince(fetchedAt: string, now: Date): string | null {
  const t = Date.parse(fetchedAt) + STALE_AFTER_DAYS * 86_400_000;
  return Number.isFinite(t) && now.getTime() >= t ? new Date(t).toISOString().slice(0, 10) : null;
}
