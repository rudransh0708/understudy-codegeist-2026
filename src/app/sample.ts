// Sample mode (D7): the bundled Northwind fixture, scored by the same engine and stored in the
// same tables, marked source "fixture" (D3). No graph calls and no product REST.
import fixture from '../../tests/fixtures/northwind.graph.json';
import { FixtureGraphSource } from '../adapters/fixture';
import { analyzeTeam } from '../engine/analyze';
import { picksForReport, type Consent } from '../engine/pick';
import { withConsent } from '../engine/consent';
import { withBackupNotes } from '../scan/backup-notes';
import { fragilityLoad } from '../engine/coverage';
import type { GraphSnapshot } from '../engine/graph';
import type { EngineSettings } from '../engine/settings';
import { collectSnapshot } from '../scan/collect';
import type { ScanKey, ScanStore, StoredReport } from '../scan/job';

/** Where the sample report is stored: no real viewer or project has these ids. */
export const SAMPLE_KEY: ScanKey = { viewer: 'sample', projectId: 'northwind-payments' };

/** The sample's snapshot (it is not stored: the fixture is bundled). */
export async function sampleSnapshot(now: Date) {
  const source = new FixtureGraphSource(fixture as GraphSnapshot, now);
  return collectSnapshot(
    source,
    { teamId: 'nw:team:payments' },
    { fetchedAt: now.toISOString(), referenceDate: source.referenceDate },
  );
}

/**
 * The sample's story (Step 5): a week ago the team was scanned. Then two items moved on:
 * - Billing retries: Sam said yes 2 days ago and the plan is in progress. A pledge adds a
 *   half-weight edge and never makes a knower (D10), so Priya is still the only one who knows it:
 *   the simulator and Rovo still say "Priya out → Billing retries stalls → Sam can cover".
 * - Ledger reconciliation (a later stage): Sam, its top eligible backup, finished the plan
 *   yesterday ("trained", a full edge); the plan is done.
 * The numbers are the engine's, scored on these two consent records.
 */
export const SAMPLE_STORY = {
  firstScanDaysAgo: 7,
  steps: [
    { unitId: 'nw:item:billing-retries', personId: 'nw:person:sam', state: 'pledged', daysAgo: 2 },
    {
      unitId: 'nw:item:ledger-reconciliation',
      personId: 'nw:person:sam',
      state: 'trained',
      daysAgo: 1,
    },
  ],
} as const;

const daysBefore = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export async function sampleReport(now: Date, settings: EngineSettings): Promise<StoredReport> {
  const plain = await sampleSnapshot(now);
  const today = plain.meta.referenceDate;
  const consents: Consent[] = SAMPLE_STORY.steps.map((x) => ({
    unitId: x.unitId,
    personId: x.personId,
    state: x.state,
    at: `${daysBefore(today, x.daysAgo)}T10:00:00.000Z`,
  }));
  const firstScan = daysBefore(today, SAMPLE_STORY.firstScanDaysAgo);
  const was = analyzeTeam(plain, settings);
  const snapshot = withConsent(plain, consents);
  const report = withBackupNotes(analyzeTeam(snapshot, settings), snapshot, consents, settings);
  // Sample picks are shown read-only: nobody can be asked on the sample team.
  const picks = picksForReport(snapshot, report.ranked, {
    settings,
    workload: snapshot.workload,
    now: now.toISOString(),
  });
  const before = new Map(was.ranked.map((r) => [r.id, r]));
  for (const row of report.ranked) {
    row.pick = picks[row.id];
    const b = before.get(row.id);
    if (b && b.F !== row.F) row.before = { F: b.F, K: b.K, scoredOn: firstScan };
  }
  return {
    scanId: 'sample',
    report,
    reused: 0,
    sample: true,
    baseline: { date: firstScan, load: fragilityLoad(was.ranked) },
  };
}

/**
 * The sample report, stored once per day: its dates are offsets from "today", so "due in 9
 * days" stays true (D7, revised in Step 5: anyone without their own scan sees it).
 */
export async function ensureSample(
  store: Pick<ScanStore, 'getReport' | 'putReport'>,
  now: Date,
  settings: EngineSettings,
): Promise<StoredReport> {
  const stored = await store.getReport(SAMPLE_KEY);
  if (stored && stored.report.referenceDate === now.toISOString().slice(0, 10)) return stored;
  const fresh = await sampleReport(now, settings);
  await store.putReport(SAMPLE_KEY, fresh);
  return fresh;
}
