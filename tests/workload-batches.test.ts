// D23 (item 4, live 12 Dec: Mei 8 → 14): open-item counts are site-wide for everyone, fetched in
// the resumable batches; a count that still fails is "open items unknown", never the scanned
// spaces' count. One scan never mixes the two.
import { describe, expect, it } from 'vitest';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { workloadId } from '../src/engine/ports';
import { picksForReport } from '../src/engine/pick';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { scanBatch, startScan, type JobDeps } from '../src/scan/job';
import { loadSnapshot } from '../src/app/project-scan';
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

function scanWith(opts: FakeOptions = {}) {
  // The fake graph records each call's field name in `calls`.
  const call = fakeGraph(opts);
  const calls = call.calls;
  const store = new MemoryStore();
  let n = 0;
  const deps: JobDeps = {
    source: new TwgGraphSource({
      call,
      rest: new RestGraphSource(fakeRest(opts)),
      cloudId: CLOUD,
      policy: instantPolicy,
    }),
    store,
    settings: DEFAULT_SETTINGS,
    now: () => REF,
    newId: () => `scan-${++n}`,
    budget: { maxRequests: 20, maxMs: 60_000 },
  };
  return { deps, store, calls };
}

async function run(opts: FakeOptions = {}) {
  const s = scanWith(opts);
  let p = await startScan(s.deps, key, PAY);
  const afterDiscovery = s.calls.length;
  const discoveryCalls = s.calls.slice(0, afterDiscovery);
  while (p.status === 'details') p = await scanBatch(s.deps, key);
  expect(p.status).toBe('done');
  const stored = await s.store.getReport(key);
  const snapshot = await loadSnapshot(s.store, stored as never, REF);
  return { ...s, stored, snapshot, discoveryCalls };
}

const candidates = (r: Awaited<ReturnType<typeof run>>) =>
  (r.stored?.report.ranked ?? []).flatMap((row) => row.pick?.candidates ?? []);

describe('open items: site-wide, in the batches (D23)', () => {
  it('phase 1 counts nothing; phase 2 counts everyone site-wide, one resumable id each', async () => {
    const r = await run();
    expect(r.discoveryCalls.filter((c) => c === 'atlassianUserAssignedJiraWorkItems')).toEqual([]);
    expect(r.snapshot.workloadSiteWide).toBe(true);
    const people = (await r.store.getDiscovery(r.stored?.scanId ?? ''))?.workloadPeople ?? [];
    expect(people.length).toBeGreaterThan(0);
    for (const p of people) expect(r.snapshot.workload?.[p]).toBeTypeOf('number');
    // Each count is its own stored row, so a batch can stop between people and resume.
    expect([...(r.store.rows.get(r.stored?.scanId ?? '')?.keys() ?? [])]).toEqual(
      expect.arrayContaining(people.map(workloadId)),
    );
    expect(candidates(r).some((c) => c.openUnknown)).toBe(false);
  });

  it('a count that still fails is "open items unknown", never the scanned spaces’ count', async () => {
    const r = await run({ failFields: ['atlassianUserAssignedJiraWorkItems'] });
    const all = candidates(r);
    expect(all.length).toBeGreaterThan(0);
    for (const c of all) {
      expect(c.openUnknown).toBe(true);
      expect(c.open).toBe(0);
      expect(c.status).not.toBe('over capacity');
      expect(c.reason).toContain('open items unknown');
      expect(c.reason).not.toMatch(/\b\d+ open items?\b/);
    }
    expect(r.stored?.report.meta.fallbacks.some((f) => /open items unknown/.test(f.reason))).toBe(
      true,
    );
  });

  it('the engine never fills a gap from the scanned spaces once counts are site-wide', async () => {
    const r = await run();
    const report = r.stored?.report;
    if (!report) throw new Error('no report');
    const someone = candidates(r)[0]?.id ?? '';
    expect(someone).not.toBe('');
    const without = Object.fromEntries(
      Object.entries(r.snapshot.workload ?? {}).filter(([id]) => id !== someone),
    );
    const opts = { settings: DEFAULT_SETTINGS, now: REF.toISOString() };
    const pickOf = (s: typeof r.snapshot) =>
      Object.values(picksForReport(s, report.ranked, opts))
        .flatMap((x) => x?.candidates ?? [])
        .find((c) => c.id === someone);
    // Site-wide (D23): unknown. A scan stored before D23: its scanned-spaces count, as before.
    expect(pickOf({ ...r.snapshot, workload: without })?.openUnknown).toBe(true);
    const legacy = pickOf({ ...r.snapshot, workload: without, workloadSiteWide: undefined });
    expect(legacy).toBeDefined();
    expect(legacy?.openUnknown).toBeUndefined();
  });
});
