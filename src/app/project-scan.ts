// Which scan a viewer sees for a project, and how much of it (D13). One path for every surface:
// the project page, the issue panel, the byline, the simulator and Rovo.
//   1. The viewer's own scan, as it is: it ran as them, so everything in it is theirs to see.
//   2. Otherwise the project's newest scan by anyone, filtered to what the viewer can open.
//   3. Otherwise (nobody has scanned the project yet, or "View sample") the Northwind sample.
import { withoutOwnWork } from '../scan/own-work';
import { assembleSnapshot } from '../engine/snapshot';
import type { TeamReport } from '../engine/analyze';
import { withDefaults } from '../engine/settings';
import type { Snapshot } from '../engine/types';
import type { ScanStore, StoredReport } from '../scan/job';
import { rowsToDetails } from '../scan/split';
import { forDisplay } from '../engine/analyze';
import { ensureSample, sampleSnapshot } from './sample';
import type { KeyValue } from './service';
import { redactReport, visibilityFor, type HiddenThing, type VisibilityPort } from './visibility';

export interface ProjectScanDeps {
  store: ScanStore;
  kv: KeyValue;
  now: () => Date;
  /** As the viewer. Absent in tests that never share a scan between viewers. */
  visibility?: VisibilityPort;
}

export interface ProjectScan {
  stored: StoredReport;
  /** The report as this viewer may see it. */
  report: TeamReport;
  /** Whose scan this is: the viewer's own, a colleague's (filtered), or the sample. */
  source: 'own' | 'shared' | 'sample';
  /** Scored items and docs removed because the viewer can't open them. */
  hiddenItems: number;
  /** What the viewer can't open (empty for their own scan and the sample). */
  hidden: HiddenThing[];
  /** The viewer has a scan of their own of this project. */
  hasOwnScan: boolean;
}

export async function loadSnapshot(
  store: ScanStore,
  r: StoredReport,
  now: Date,
): Promise<Snapshot> {
  if (r.sample) return sampleSnapshot(now);
  const [discovery, rows] = await Promise.all([
    store.getDiscovery(r.scanId),
    store.getRows(r.scanId),
  ]);
  if (!discovery) throw new Error('The scan’s data is missing: rescan, then try again');
  // The same snapshot the scan scored: Understudy's own items left out (own-work.ts).
  return withoutOwnWork(
    assembleSnapshot(discovery, [rowsToDetails(rows)], {
      fetchedAt: r.report.meta.fetchedAt,
      referenceDate: r.report.referenceDate,
    }),
    r.ownWork,
  );
}

export async function projectScan(
  d: ProjectScanDeps,
  viewer: string,
  projectId: string,
  opts: { sample?: boolean } = {},
): Promise<ProjectScan> {
  const own = await d.store.getReport({ viewer, projectId });
  const hasOwnScan = Boolean(own && !own.sample);
  const sample = async (): Promise<ProjectScan> => {
    const stored = await ensureSample(d.store, d.now(), withDefaults());
    return {
      stored,
      report: forDisplay(stored.report),
      source: 'sample',
      hiddenItems: 0,
      hidden: [],
      hasOwnScan,
    };
  };
  if (opts.sample) return sample();
  if (own && !own.sample)
    return {
      stored: own,
      report: forDisplay(own.report),
      source: 'own',
      hiddenItems: 0,
      hidden: [],
      hasOwnScan,
    };
  const author = await d.store.latestViewerOf(projectId);
  const shared = author ? await d.store.getReport({ viewer: author, projectId }) : null;
  if (!shared || shared.sample) return sample();
  // Never show a colleague's scan unchecked: without a way to ask, show nothing of it.
  if (!d.visibility) return sample();
  const snapshot = await loadSnapshot(d.store, shared, d.now());
  const { hidden } = await visibilityFor(
    viewer,
    shared.scanId,
    snapshot,
    d.visibility,
    d.kv,
    d.now(),
  );
  // Today's words first, then the redaction: rebuilt sentences never bring back a hidden title.
  const { report, hiddenItems } = redactReport(forDisplay(shared.report), snapshot, hidden);
  return { stored: shared, report, source: 'shared', hiddenItems, hidden, hasOwnScan };
}
