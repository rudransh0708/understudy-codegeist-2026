import { describe, expect, it } from 'vitest';
import fixture from './fixtures/northwind.graph.json';
import { FixtureGraphSource } from '../src/adapters/fixture';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { analyzeTeam } from '../src/engine/analyze';
import type { GraphSnapshot } from '../src/engine/graph';
import type { GraphSource } from '../src/engine/ports';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { collectSnapshot } from '../src/scan/collect';
import { changedIds, scanBatch, startScan, type JobDeps } from '../src/scan/job';
import {
  CLOUD,
  fakeGraph,
  fakeIds,
  fakeRest,
  type FakeOptions,
  instantPolicy,
} from './helpers/fake-site';
import { MemoryStore } from './helpers/memory-store';

const REF = new Date('2026-12-03T12:00:00Z');
const key = { viewer: 'acc-viewer', projectId: '10000' };
const PAY = { jiraSpaceId: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', jiraSpaceKey: 'PAY' };

let ids = 0;
function deps(
  source: GraphSource,
  store = new MemoryStore(),
  budget = { maxRequests: 20, maxMs: 60_000 },
): JobDeps {
  return {
    source,
    store,
    settings: DEFAULT_SETTINGS,
    now: () => REF,
    newId: () => `scan-${++ids}`,
    budget,
  };
}
const twg = (opts: FakeOptions = {}) =>
  new TwgGraphSource({
    call: fakeGraph(opts),
    rest: new RestGraphSource(fakeRest(opts)),
    cloudId: CLOUD,
    policy: instantPolicy,
  });

async function runToEnd(d: JobDeps, incremental = false, target = PAY) {
  let p = await startScan(d, key, target, incremental);
  const seen = [p];
  while (p.status === 'details') seen.push((p = await scanBatch(d, key)));
  return seen;
}

describe('chunked scan job', () => {
  it('runs phase 2 in several batches with growing progress, and stores the same report as one pass', async () => {
    const d = deps(twg());
    const steps = await runToEnd(d);
    expect(steps.length).toBeGreaterThan(3);
    const done = steps.map((s) => s.done);
    expect(done).toEqual([...done].sort((a, b) => a - b));
    expect(steps.at(-1)).toMatchObject({ status: 'done', error: null });
    expect(steps.at(-1)?.done).toBe(steps.at(-1)?.total);

    const stored = await (d.store as MemoryStore).getReport(key);
    const oneShot = analyzeTeam(
      await collectSnapshot(twg(), PAY, {
        fetchedAt: REF.toISOString(),
        referenceDate: '2026-12-03',
      }),
    );
    expect(stored?.report.ranked.map((r) => [r.title, r.F])).toEqual(
      oneShot.ranked.map((r) => [r.title, r.F]),
    );
    expect(stored?.report.ranked[0]?.key).toBe('PAY-1');
    expect(stored?.report.meta.requests).toBeGreaterThan(0);
  });

  it('resumes after an interrupted batch: state lives in the store, not the process', async () => {
    const store = new MemoryStore();
    await startScan(deps(twg(), store), key, PAY);
    await scanBatch(deps(twg(), store), key);
    // A new process (another resolver call) picks up where the last left off.
    let p = await scanBatch(deps(twg(), store), key);
    while (p.status === 'details') p = await scanBatch(deps(twg(), store), key);
    expect(p.status).toBe('done');
    expect((await store.getReport(key))?.report.ranked[0]?.title).toBe('Billing retries');
  });

  it('incremental rescan refetches only changed ids and reuses the rest, with the same answer', async () => {
    const store = new MemoryStore();
    await runToEnd(deps(twg(), store));
    const first = await store.getReport(key);
    const steps = await runToEnd(deps(twg(), store), true);
    const last = steps.at(-1);
    // The fake site's items were all updated before the first scan started: nothing changed.
    expect(last?.reused).toBe(last?.total);
    expect(last?.requests).toBe(0);
    const second = await store.getReport(key);
    expect(second?.report.ranked).toEqual(first?.report.ranked);
    expect(store.rows.has(first?.scanId ?? '')).toBe(false);
  });

  it('marks the scan failed after batches that make no progress', async () => {
    const d = deps(twg({ failFields: ['jiraWorkItemComments'] }), new MemoryStore(), {
      maxRequests: 1,
      maxMs: 60_000,
    });
    const steps = await runToEnd(d);
    expect(steps.at(-1)).toMatchObject({ status: 'failed' });
    expect(steps.at(-1)?.error).toMatch(/fetched nothing/);
  });

  it('abandons an unfinished scan when a new one starts', async () => {
    const store = new MemoryStore();
    const first = await startScan(deps(twg(), store), key, PAY);
    await startScan(deps(twg(), store), key, PAY);
    expect(store.discoveries.has(first.scanId)).toBe(false);
  });

  it('refuses a batch with no scan, and returns the state of a finished one unchanged', async () => {
    const d = deps(new FixtureGraphSource(fixture as GraphSnapshot, REF));
    await expect(scanBatch(d, key)).rejects.toThrow(/No scan in progress/);
    const steps = await runToEnd({ ...d, budget: undefined }, false, {
      jiraSpaceId: 'nw:space:PAY',
      jiraSpaceKey: 'PAY',
    });
    expect(await scanBatch(d, key)).toEqual(steps.at(-1));
  });

  it('changedIds: new ids, ids without a date, and ids updated since', () => {
    const base = {
      teamId: 't',
      teams: [],
      people: [],
      spaces: [],
      edges: [],
      log: { requests: 0, durationMs: 0, failedRequestIds: [], fallbacks: [] },
    };
    const w = (id: string, updated: string | null) => ({
      id,
      key: null,
      title: id,
      kind: 'workItem' as const,
      spaceId: 's',
      status: 'todo' as const,
      priority: null,
      due: null,
      parentId: null,
      links: [],
      goalIds: [],
      updated,
    });
    const prev = {
      ...base,
      workItems: [w('a', '2026-12-01'), w('b', '2026-12-01'), w('c', null)],
      pages: [],
    };
    const next = {
      ...base,
      workItems: [w('a', '2026-12-01'), w('b', '2026-12-05'), w('c', null), w('d', '2026-12-01')],
      pages: [],
    };
    expect(changedIds(next, prev, '2026-12-03')).toEqual(['b', 'c', 'd']);
  });
});
