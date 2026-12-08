// Sample mode (D7): the bundled Northwind fixture, scored by the same engine and stored in the
// same tables, marked source "fixture" (D3). No graph calls and no product REST.
import fixture from '../../tests/fixtures/northwind.graph.json';
import { FixtureGraphSource } from '../adapters/fixture';
import { analyzeTeam } from '../engine/analyze';
import { picksForReport } from '../engine/pick';
import type { GraphSnapshot } from '../engine/graph';
import type { EngineSettings } from '../engine/settings';
import { collectSnapshot } from '../scan/collect';
import type { ScanKey, StoredReport } from '../scan/job';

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

export async function sampleReport(now: Date, settings: EngineSettings): Promise<StoredReport> {
  const snapshot = await sampleSnapshot(now);
  const report = analyzeTeam(snapshot, settings);
  // Sample picks are shown read-only: nobody can be asked on the sample team.
  const picks = picksForReport(snapshot, report.ranked, {
    settings,
    workload: snapshot.workload,
    now: now.toISOString(),
  });
  for (const row of report.ranked) row.pick = picks[row.id];
  return { scanId: 'sample', report, reused: 0, sample: true };
}
