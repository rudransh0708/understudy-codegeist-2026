// The sample's briefs (Step 5 Part C): recorded model answers for two Northwind epics, replayed
// through the real brief pipeline (inputs, citation check, one retry) with no AI call and no
// cost. They are the CI recordings in tests/fixtures/briefs, so the sample shows exactly what
// the evaluation checks. Pages are not read in the sample, so each brief says so.
import billing from '../../tests/fixtures/briefs/billing-retries.json';
import ledger from '../../tests/fixtures/briefs/ledger-reconciliation.json';
import type { Snapshot } from '../engine/types';
import { droppedOverall, generateBrief } from '../llm/brief';
import { briefInputFrom } from '../llm/retrieve';
import { recordedModel, type Recording } from '../llm/recorded-model';
import type { StoredBrief } from './handover';
import { SAMPLE_BRIEF_MODEL } from './sample-brief-model';

const RECORDINGS = [billing, ledger] as Recording[];

export async function sampleBrief(
  snapshot: Snapshot,
  unitId: string,
  now: Date,
): Promise<StoredBrief | null> {
  const rec = RECORDINGS.find((r) => r.unit === unitId);
  if (!rec) return null;
  const { input, citations } = briefInputFrom(snapshot, unitId, '', []);
  const result = await generateBrief(recordedModel(rec), input);
  return {
    id: `sample|${unitId}`,
    projectId: 'northwind-payments',
    unitId,
    hash: 'sample',
    model: SAMPLE_BRIEF_MODEL,
    brief: result.brief,
    dropped: droppedOverall(result.attempts, result.brief),
    citations,
    attempts: result.attempts.length,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    raw: null,
    createdAt: now.toISOString(),
  };
}
