// Runs a whole scan in one process: phase 1, then phase-2 batches until every id is done. Used
// by the fixture (sample mode, tests, `npm run eval`). Live scans run the same steps one batch
// per resolver call instead (scan-state.ts).
import {
  BATCH_BUDGET,
  detailIds,
  type Budget,
  type GraphSource,
  type ScanTarget,
} from '../engine/ports';
import { assembleSnapshot } from '../engine/snapshot';
import type { Snapshot } from '../engine/types';

export async function collectSnapshot(
  source: GraphSource,
  target: ScanTarget,
  at: { fetchedAt: string; referenceDate: string },
  budget: Budget = BATCH_BUDGET,
): Promise<Snapshot> {
  const discovery = await source.discover(target);
  let pending = detailIds(discovery);
  const batches = [];
  while (pending.length) {
    const batch = await source.details(discovery, pending, budget);
    if (!batch.done.length) throw new Error('a scan batch made no progress');
    batches.push(batch);
    const done = new Set(batch.done);
    pending = pending.filter((id) => !done.has(id));
  }
  return assembleSnapshot(discovery, batches, at);
}
