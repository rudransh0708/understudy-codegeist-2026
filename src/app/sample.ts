// Sample mode (D7): the bundled Northwind fixture, scored by the same engine and stored in the
// same tables, marked source "fixture" (D3). No graph calls and no product REST.
import fixture from '../../tests/fixtures/northwind.graph.json';
import { FixtureGraphSource } from '../adapters/fixture';
import { analyzeTeam } from '../engine/analyze';
import type { GraphSnapshot } from '../engine/graph';
import type { EngineSettings } from '../engine/settings';
import { collectSnapshot } from '../scan/collect';
import type { ScanKey, StoredReport } from '../scan/job';

/** Where the sample report is stored: no real viewer or project has these ids. */
export const SAMPLE_KEY: ScanKey = { viewer: 'sample', projectId: 'northwind-payments' };

export async function sampleReport(now: Date, settings: EngineSettings): Promise<StoredReport> {
  const source = new FixtureGraphSource(fixture as GraphSnapshot, now);
  const snapshot = await collectSnapshot(
    source,
    { teamId: 'nw:team:payments' },
    { fetchedAt: now.toISOString(), referenceDate: source.referenceDate },
  );
  return { scanId: 'sample', report: analyzeTeam(snapshot, settings), reused: 0, sample: true };
}
