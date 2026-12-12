// The chunked scan (D1): phase 1 in startScan, phase 2 one batch per scanBatch call, each a
// separate user-invoked resolver call driven by the Custom UI. State and pointers live in KVS,
// discovery, per-id rows and reports in SQL (D5); both behind ScanStore so this file has no
// Forge imports and is tested with an in-memory store.
import { allScores, analyzeTeam, type TeamReport } from '../engine/analyze';
import { fragilityLoad, type LoadPoint } from '../engine/coverage';
import { withConsent } from '../engine/consent';
import { picksForReport, type Consent } from '../engine/pick';
import {
  BATCH_BUDGET,
  detailIds,
  mergeLogs,
  type Budget,
  type Discovery,
  type GraphSource,
  type ScanTarget,
  type SourceLog,
  emptyLog,
  workloadPerson,
} from '../engine/ports';
import type { EngineSettings } from '../engine/settings';
import type { SnapshotMeta } from '../engine/types';
import { assembleSnapshot } from '../engine/snapshot';
import { hasOwnWork, ownWorkIn, withoutOwnWork, type OwnArtifacts, type OwnWork } from './own-work';
import { withBackupNotes } from './backup-notes';
import {
  BudgetExhausted,
  RateLimited,
  SLOW_RETRY_MS,
  SlowAtlassian,
  TooMuchWork,
} from '../adapters/meter';
import { scanHealth, type ScanHealth } from './health';
import { rowsToDetails, splitDetails, type DetailRow } from './split';

/** One cache per viewer and project: a scan only shows what its viewer could see (D1). */
export interface ScanKey {
  viewer: string;
  projectId: string;
}

export type ScanStatus = 'details' | 'done' | 'failed';

export interface ScanState {
  scanId: string;
  projectKey: string;
  status: ScanStatus;
  total: number;
  pending: string[];
  /** Ids whose rows were copied from the previous scan (incremental rescan). */
  reused: number;
  startedAt: string;
  finishedAt: string | null;
  previousScanId: string | null;
  /** Phase-2 log (phase 1's is stored with the discovery). */
  log: SourceLog;
  batches: number;
  stalls: number;
  /** When the server started asking us to wait without any progress since (429s), or null. */
  waitingSince?: string | null;
  error: string | null;
}

export interface StoredReport {
  scanId: string;
  report: TeamReport;
  reused: number;
  sample: boolean;
  /** A later scan that was degraded and so did not replace this one (shown as a banner). */
  degradedRun?: DegradedRun;
  /**
   * The fragility load of the first good scan kept for this key (D15): the coverage line's
   * "fragility down X% since <date>". Carried forward by every good scan.
   */
  baseline?: LoadPoint;
  /** Understudy's own handover items and comments, left out of this scan (own-work.ts). */
  ownWork?: OwnWork;
}

export interface DegradedRun {
  scanId: string;
  finishedAt: string;
  health: ScanHealth;
  meta: SnapshotMeta;
}

export interface ScanStore {
  getState(k: ScanKey): Promise<ScanState | null>;
  setState(k: ScanKey, s: ScanState): Promise<void>;
  putDiscovery(scanId: string, d: Discovery): Promise<void>;
  getDiscovery(scanId: string): Promise<Discovery | null>;
  putRows(scanId: string, rows: Map<string, DetailRow>): Promise<void>;
  /** Copies the rows of `ids` from one scan to another; returns how many were copied. */
  copyRows(from: string, to: string, ids: readonly string[]): Promise<number>;
  getRows(scanId: string): Promise<Map<string, DetailRow>>;
  putReport(k: ScanKey, r: StoredReport): Promise<void>;
  getReport(k: ScanKey): Promise<StoredReport | null>;
  /** Whose scan of this project is the newest (D13: everyone sees it, filtered), or null. */
  latestViewerOf(projectId: string): Promise<string | null>;
  /** The projects this viewer has their own (non-sample) scan of. */
  projectsOf(viewer: string): Promise<string[]>;
  deleteScan(scanId: string): Promise<void>;
}

export interface Progress {
  scanId: string;
  status: ScanStatus;
  total: number;
  done: number;
  reused: number;
  batches: number;
  requests: number;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  /** The server asked us to wait (rate limit): resume the scan after this long. */
  resumeInMs?: number;
}

export interface JobDeps {
  source: GraphSource;
  store: ScanStore;
  settings: EngineSettings;
  now: () => Date;
  newId: () => string;
  budget?: Budget;
  /** Consent records for this project: pledges and training count toward K (D10). */
  consents?: () => Promise<Consent[]>;
  /** Understudy's own Jira writes in this project, label-verified (own-work.ts). */
  ownArtifacts?: () => Promise<OwnArtifacts>;
}

/** Failed request ids kept per scan: enough for a support ticket, small enough for KVS. */
const MAX_FAILED_IDS = 100;
/** Batches in a row that finish no id, without being asked to wait, before the scan fails. */
const MAX_STALLS = 3;
/** How long a scan keeps resuming while the server only asks it to wait (429s). */
export const MAX_WAITING_MS = 10 * 60_000;
/** Bounds on the pause the UI makes before the next batch. */
const RESUME_MS = { min: 1000, max: 60_000 };

/** Shown while a scan waits on a 429 or a "temporarily unavailable" graph error. */
export const rateLimitedNow = (ms: number) =>
  `Atlassian is busy, retrying in ${Math.round(ms / 1000)} s…`;

/** Shown while a scan retries a discovery that ran out of time (slow answers, transient). */
export const slowNow = (ms: number) =>
  `Atlassian answered slowly, retrying in ${Math.round(ms / 1000)} s…`;

/** Plain words for the two ways a scan gives up; the last good scan stays on screen. */
export const SCAN_FAILED = {
  stalled:
    'The scan stopped making progress (3 batches in a row fetched nothing). Your last good scan is still shown. Try again in a few minutes.',
  tooBig:
    'This space has more work than the scan could list in one step (over 90 requests). Your last good scan is still shown. Tell us the space size so we can raise the limit.',
  busy: 'Atlassian asked us to wait on 5 tries in a row, so the scan didn’t start. Your last good scan is still shown. Try again in a few minutes.',
  slow: 'Atlassian answered too slowly to start the scan, on 5 tries in a row. Your last good scan is still shown. Try again in a few minutes.',
  rateLimited:
    'Atlassian stayed busy for 10 minutes, so the scan paused. Your last complete scan is still shown. Try again later: the scan picks up where it stopped.',
};

export const progressOf = (s: ScanState): Progress => ({
  scanId: s.scanId,
  status: s.status,
  total: s.total,
  done: s.total - s.pending.length,
  reused: s.reused,
  batches: s.batches,
  requests: s.log.requests,
  startedAt: s.startedAt,
  finishedAt: s.finishedAt,
  error: s.error,
});

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Ids an incremental rescan must fetch again: new ids, and ids changed since the previous scan
 * started (Jira `updated` from REST, page `lastUpdatedAt` from the graph). A new comment updates
 * the work item, so its comments are refetched; a goal link or a page comment does not, so a
 * full rescan is the way to pick those up.
 */
export function changedIds(next: Discovery, prev: Discovery, since: string): string[] {
  const before = new Set(detailIds(prev));
  const updated = new Map<string, string | null>([
    ...next.workItems.map((w) => [w.id, w.updated] as const),
    ...next.pages.map((p) => [p.id, p.updated] as const),
  ]);
  return detailIds(next).filter((id) => {
    const u = updated.get(id);
    return !before.has(id) || !u || u >= since;
  });
}

/** Phase 1: one resolver call. `incremental` reuses unchanged rows of the last finished scan. */
export async function startScan(
  deps: JobDeps,
  key: ScanKey,
  target: ScanTarget & { jiraSpaceKey?: string },
  incremental = false,
): Promise<Progress> {
  const { source, store, now, newId } = deps;
  const startedAt = now().toISOString();
  let discovery: Discovery;
  try {
    discovery = await source.discover(target);
  } catch (err) {
    if (!(err instanceof BudgetExhausted)) throw err;
    // Only the request cap means "too much work". A wait the server asked for, or time spent
    // on slow answers, is transient: the UI tries again after resumeInMs, up to 5 times; the
    // last try says so plainly instead of asking for another (live 11 Dec, PAY).
    console.warn(`scan discovery stopped: ${err.message}`);
    const transient = !(err instanceof TooMuchWork);
    const waitMs = err instanceof RateLimited ? err.waitMs : SLOW_RETRY_MS;
    const resumeInMs =
      transient && !target.lastTry
        ? Math.min(RESUME_MS.max, Math.max(RESUME_MS.min, waitMs))
        : undefined;
    const slow = err instanceof SlowAtlassian || !(err instanceof RateLimited);
    const error = !transient
      ? SCAN_FAILED.tooBig
      : resumeInMs
        ? (slow ? slowNow : rateLimitedNow)(resumeInMs)
        : slow
          ? SCAN_FAILED.slow
          : SCAN_FAILED.busy;
    return {
      scanId: '',
      status: 'failed',
      total: 0,
      done: 0,
      reused: 0,
      batches: 0,
      requests: 0,
      startedAt,
      finishedAt: null,
      error,
      ...(resumeInMs && { resumeInMs }),
    };
  }
  const scanId = newId();
  // An unfinished earlier scan is abandoned; the last finished one stays until this one ends.
  const running = await store.getState(key);
  if (running && running.status !== 'done') await store.deleteScan(running.scanId);
  const last = await store.getReport(key);
  let pending = detailIds(discovery);
  let reused = 0;
  const previousScanId = last && !last.sample ? last.scanId : null;
  if (previousScanId && incremental) {
    const prevDiscovery = await store.getDiscovery(previousScanId);
    // Never mix graph and REST-only scans: their ids and teams differ.
    if (prevDiscovery && prevDiscovery.teamId === discovery.teamId) {
      const since = last?.report.meta.fetchedAt ?? '';
      const changed = new Set(changedIds(discovery, prevDiscovery, since));
      // Open-item counts change without their item changing: always counted again (D23).
      const keep = pending.filter((id) => !changed.has(id) && !workloadPerson(id));
      reused = await store.copyRows(previousScanId, scanId, keep);
      pending = pending.filter((id) => changed.has(id) || workloadPerson(id));
    }
  }
  await store.putDiscovery(scanId, discovery);
  const state: ScanState = {
    scanId,
    projectKey: target.jiraSpaceKey ?? '',
    status: 'details',
    total: pending.length + reused,
    pending,
    reused,
    startedAt,
    finishedAt: null,
    previousScanId,
    log: emptyLog(),
    batches: 0,
    stalls: 0,
    error: null,
  };
  if (!pending.length) return finish(deps, key, state, discovery);
  await store.setState(key, state);
  return progressOf(state);
}

/** Phase 2: one batch of ≤ 90 requests / 12.5 s, then finish when nothing is pending. */
export async function scanBatch(deps: JobDeps, key: ScanKey): Promise<Progress> {
  const { source, store } = deps;
  const state = await store.getState(key);
  if (!state) throw new Error('No scan in progress: start one first');
  if (state.status !== 'details') return progressOf(state);
  const discovery = await store.getDiscovery(state.scanId);
  if (!discovery) return fail(deps, key, state, 'The scan’s phase-1 data is missing');

  const batch = await source.details(discovery, state.pending, deps.budget ?? BATCH_BUDGET);
  const done = new Set(batch.done);
  if (done.size) await store.putRows(state.scanId, splitDetails(batch));
  const { waitMs, ...batchLog } = batch.log;
  const log = mergeLogs([state.log, batchLog]);
  log.failedRequestIds = [...new Set(log.failedRequestIds)].slice(0, MAX_FAILED_IDS);
  // A batch that ended because the server asked us to wait is pending progress, not "empty".
  const waiting = !done.size && Boolean(waitMs);
  const nowIso = deps.now().toISOString();
  const next: ScanState = {
    ...state,
    pending: state.pending.filter((id) => !done.has(id)),
    log,
    batches: state.batches + 1,
    stalls: done.size || waiting ? 0 : state.stalls + 1,
    waitingSince: waiting ? (state.waitingSince ?? nowIso) : null,
  };
  if (next.stalls >= MAX_STALLS) return fail(deps, key, next, SCAN_FAILED.stalled);
  if (next.waitingSince && Date.parse(nowIso) - Date.parse(next.waitingSince) >= MAX_WAITING_MS)
    return fail(deps, key, next, SCAN_FAILED.rateLimited);
  if (!next.pending.length) return finish(deps, key, next, discovery);
  await store.setState(key, next);
  return {
    ...progressOf(next),
    ...(waitMs && {
      resumeInMs: Math.min(RESUME_MS.max, Math.max(RESUME_MS.min, waitMs)),
    }),
  };
}

async function fail(deps: JobDeps, key: ScanKey, state: ScanState, error: string) {
  const next: ScanState = { ...state, status: 'failed', error, finishedAt: null };
  await deps.store.setState(key, next);
  return progressOf(next);
}

async function finish(
  deps: JobDeps,
  key: ScanKey,
  state: ScanState,
  discovery: Discovery,
): Promise<Progress> {
  const { store, now, settings } = deps;
  const rows = await store.getRows(state.scanId);
  const previous = await store.getReport(key);
  const lastGood =
    previous && !previous.sample && !scanHealth(previous.report.meta).degraded ? previous : null;
  const goalsNotRefreshed = await reuseGoals(store, rows, lastGood?.scanId ?? null);
  const details = { ...rowsToDetails(rows), log: state.log };
  const assembled = assembleSnapshot(discovery, [details], {
    fetchedAt: state.startedAt,
    referenceDate: isoDay(now()),
  });
  // Our own handover tasks and comments are never knowledge (own-work.ts, live 12 Dec).
  const artifacts = await deps.ownArtifacts?.();
  const ownWork = artifacts ? ownWorkIn(assembled, artifacts) : undefined;
  const snapshot = withoutOwnWork(assembled, ownWork);
  if (goalsNotRefreshed) snapshot.meta.goalsNotRefreshed = goalsNotRefreshed;
  const consents = (await deps.consents?.()) ?? [];
  const withPledges = withConsent(snapshot, consents);
  // Why lines for a backup's yes and their work since (backup-notes.ts, live 12 Dec).
  const report = withBackupNotes(
    analyzeTeam(withPledges, settings),
    withPledges,
    consents,
    settings,
  );
  const picks = picksForReport(withPledges, report.ranked, {
    settings,
    consents,
    workload: withPledges.workload,
    now: now().toISOString(),
  });
  for (const row of report.ranked) row.pick = picks[row.id];
  const health = scanHealth(report.meta, lastGood?.report.meta);
  const finishedAt = now().toISOString();
  // P1: from "Scan" to done, as people wait for it (batches, pauses for rate limits included).
  report.meta.scanMs = Date.parse(finishedAt) - Date.parse(state.startedAt);
  const next: ScanState = { ...state, status: 'done', finishedAt };
  if (health.degraded && lastGood) {
    // Keep the last good scan as the view; note the degraded run, and drop its data.
    await store.putReport(key, {
      ...lastGood,
      degradedRun: { scanId: state.scanId, finishedAt, health, meta: report.meta },
    });
    await store.setState(key, { ...next, previousScanId: lastGood.scanId });
    await store.deleteScan(state.scanId);
    return progressOf(next);
  }
  if (!health.degraded) markBefore(report, lastGood?.report ?? null);
  await store.putReport(key, {
    scanId: state.scanId,
    report,
    reused: state.reused,
    sample: false,
    ...(!health.degraded && { baseline: baselineOf(lastGood, report) }),
    ...(hasOwnWork(ownWork) && { ownWork }),
  });
  await store.setState(key, next);
  if (state.previousScanId && state.previousScanId !== state.scanId)
    await store.deleteScan(state.previousScanId);
  return progressOf(next);
}

/**
 * D15: the first good scan's load, carried forward. A report stored before D15 has none, so the
 * last good scan becomes the baseline; with no earlier scan, this scan is the baseline.
 */
function baselineOf(lastGood: StoredReport | null, report: TeamReport): LoadPoint {
  if (lastGood?.baseline) return lastGood.baseline;
  const from = lastGood?.report ?? report;
  return { date: from.referenceDate, load: fragilityLoad(from.ranked) };
}

/**
 * D14: items whose goal links couldn't be read take the last good scan's links for that item
 * (goal names and goal-owner edges with them); with no earlier scan they count as not
 * goal-linked. Changes `rows` in place; returns what to tell people, or null if nothing failed.
 */
async function reuseGoals(
  store: Pick<ScanStore, 'getRows'>,
  rows: Map<string, DetailRow>,
  lastGoodScanId: string | null,
): Promise<{ items: number; reused: number } | null> {
  const unknown = [...rows].filter(([, r]) => r.goalsUnknown?.length);
  if (!unknown.length) return null;
  const before = lastGoodScanId
    ? await store.getRows(lastGoodScanId)
    : new Map<string, DetailRow>();
  let reused = 0;
  for (const [id, row] of unknown) {
    const old = before.get(id);
    if (!old || old.goalsUnknown?.length) continue;
    const goalIds = new Set(old.goals.map((g) => g.id));
    row.goals = old.goals;
    row.goalLinks = old.goalLinks;
    row.edges = [...row.edges, ...old.edges.filter((e) => goalIds.has(e.targetId))];
    reused += 1;
  }
  return { items: unknown.length, reused };
}

/** "Fragility before → after": each row keeps the previous scan's F and K when they changed. */
export function markBefore(report: TeamReport, previous: TeamReport | null): void {
  if (!previous) return;
  const old = new Map(allScores(previous).map((s) => [s.id, s]));
  for (const row of report.ranked) {
    const was = old.get(row.id);
    if (was && (Math.abs(was.F - row.F) >= 0.005 || Math.abs(was.K - row.K) >= 0.005))
      row.before = { F: was.F, K: was.K, scoredOn: previous.referenceDate };
  }
}
