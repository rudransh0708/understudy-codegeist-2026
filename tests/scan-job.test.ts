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
import type { CallPolicy } from '../src/adapters/twg/pacing';
import { changedIds, SCAN_FAILED, scanBatch, startScan, type JobDeps } from '../src/scan/job';
import {
  CLOUD,
  fakeGraph,
  fakeIds,
  fakeRest,
  type FakeOptions,
  instantPolicy,
  WRAPPED_429,
} from './helpers/fake-site';
import { MemoryStore } from './helpers/memory-store';
import { scanHealth } from '../src/scan/health';
import { classify } from '../src/adapters/twg/pacing';
import { kvGoalCache } from '../src/adapters/twg/goal-cache';
import type { TeamReport } from '../src/engine/analyze';
import { MemoryKv } from './helpers/memory-kv';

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

const twgWith = (call: ReturnType<typeof fakeGraph>) =>
  new TwgGraphSource({
    call,
    rest: new RestGraphSource(fakeRest()),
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
    // Only the open-item counts are fetched again (one request per person): they change
    // without any item in the project changing (D23).
    const people = (await store.getDiscovery(last?.scanId ?? ''))?.workloadPeople ?? [];
    expect(people.length).toBeGreaterThan(0);
    expect(last?.reused).toBe((last?.total ?? 0) - people.length);
    expect(last?.requests).toBe(people.length);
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
    expect(steps.at(-1)?.error).toMatch(/last good scan is still shown/);
  });

  describe('rate limits (step4-live.md: "3 batches in a row fetched nothing" at 48/49)', () => {
    // Backoff schedule with one entry, so a 429 asks for a wait; the batch's time budget is too
    // short to wait 30 s inside it, so the batch ends and the scan must resume after the wait.
    const rlPolicy = (onNoRoom: CallPolicy['onNoRoom']) => ({
      ...instantPolicy(onNoRoom),
      rateLimitMs: [2000],
    });
    const stormy = (opts: FakeOptions) =>
      new TwgGraphSource({
        call: fakeGraph(opts),
        rest: new RestGraphSource(fakeRest(opts)),
        cloudId: CLOUD,
        policy: rlPolicy,
      });
    const short = { maxRequests: 20, maxMs: 10_000 };
    const clean = fakeGraph();

    it('a 429 storm at the end of a scan: waiting batches are not "empty"; the scan finishes', async () => {
      // Count a clean scan's graph calls, then storm the last few (8 batches in a row).
      await runToEnd(deps(twgWith(clean)));
      const from = clean.calls.length - 3;
      const d = deps(stormy({ rateLimit: { from, count: 8 } }), new MemoryStore(), short);
      const steps = await runToEnd(d);
      const waits = steps.filter((s) => s.resumeInMs);
      expect(waits.length).toBeGreaterThanOrEqual(3);
      // The server's Retry-After (30 s) is what the UI waits before resuming.
      expect(waits[0]?.resumeInMs).toBe(30_000);
      expect(steps.at(-1)).toMatchObject({ status: 'done', error: null });
      expect(steps.at(-1)?.done).toBe(steps.at(-1)?.total);
      const report = (await (d.store as MemoryStore).getReport(key))?.report;
      expect(report?.ranked[0]?.key).toBe('PAY-1');
    });

    it('gives up in plain words after 10 minutes of waiting, keeping the last good scan', async () => {
      const store = new MemoryStore();
      await runToEnd(deps(twg(), store));
      const good = await store.getReport(key);
      let t = REF.getTime();
      const d: JobDeps = {
        ...deps(stormy({ rateLimit: { from: 30, count: 10_000 } }), store, short),
        // Each resolver call happens a minute after the last (the UI waits between them).
        now: () => new Date((t += 60_000)),
      };
      const steps = await runToEnd(d);
      expect(steps.at(-1)).toMatchObject({ status: 'failed' });
      expect(steps.at(-1)?.error).toBe(SCAN_FAILED.rateLimited);
      expect(steps.at(-1)?.error).not.toMatch(/HTTP|429|graphql/i);
      expect((await store.getReport(key))?.scanId).toBe(good?.scanId);
    });

    it('a 429 before the scan can start says when it will retry, never a raw error', async () => {
      const rest = new RestGraphSource(fakeRest({ restRateLimit: { from: 0, count: 1 } }));
      const p = await startScan(deps(rest), key, PAY);
      expect(p).toMatchObject({ status: 'failed', resumeInMs: 20_000 });
      expect(p.error).toBe('Atlassian is busy, retrying in 20 s…');
      // The retry goes through.
      const steps = await runToEnd(deps(rest));
      expect(steps.at(-1)?.status).toBe('done');
    });
  });

  describe('transient graph errors (live 9 Dec: "Permission checks are temporarily unavailable")', () => {
    // One retry that never fits a short batch, so a transient error ends the batch and asks to
    // wait, exactly like a 429.
    const tPolicy = (onNoRoom: CallPolicy['onNoRoom']) => ({
      ...instantPolicy(onNoRoom),
      transientMs: [20_000],
    });
    const flaky = (opts: FakeOptions) =>
      new TwgGraphSource({
        call: fakeGraph(opts),
        rest: new RestGraphSource(fakeRest(opts)),
        cloudId: CLOUD,
        policy: tPolicy,
      });
    const short = { maxRequests: 20, maxMs: 10_000 };

    it('a storm mid-scan that clears: the scan waits, resumes and completes, not degraded', async () => {
      const clean = fakeGraph();
      await runToEnd(deps(twgWith(clean)));
      const from = Math.floor(clean.calls.length / 2);
      const d = deps(flaky({ transient: { from, count: 6 } }), new MemoryStore(), short);
      const steps = await runToEnd(d);
      const waits = steps.filter((s) => s.resumeInMs);
      expect(waits.length).toBeGreaterThanOrEqual(3);
      expect(waits[0]?.error ?? '').not.toMatch(/Permission|graph|Query/i);
      expect(steps.at(-1)).toMatchObject({ status: 'done', error: null });
      const stored = await (d.store as MemoryStore).getReport(key);
      const meta = stored?.report.meta;
      expect(meta && scanHealth(meta).degraded).toBe(false);
      expect(meta?.failedRequestIds).toEqual([]);
    });

    it('a storm during discovery asks to wait; the next try scans cleanly', async () => {
      const opts = { transient: { from: 0, count: 1 } };
      const call = fakeGraph(opts);
      const source = new TwgGraphSource({
        call,
        rest: new RestGraphSource(fakeRest(opts)),
        cloudId: CLOUD,
        policy: tPolicy,
      });
      const p = await startScan(deps(source), key, PAY);
      expect(p).toMatchObject({ status: 'failed', resumeInMs: 20_000 });
      expect(p.error).toBe('Atlassian is busy, retrying in 20 s…');
      const steps = await runToEnd(deps(source));
      expect(steps.at(-1)).toMatchObject({ status: 'done', error: null });
      const meta = (await (deps(source).store as MemoryStore).getReport(key))?.report.meta;
      expect(meta === undefined || !scanHealth(meta).degraded).toBe(true);
    });

    it('if it persists to the last try, the scan finishes on REST, flagged degraded', async () => {
      const store = new MemoryStore();
      const source = flaky({ transient: { from: 0, count: 100_000 } });
      const p = await startScan(deps(source, store), key, { ...PAY, lastTry: true });
      let last = p;
      while (last.status === 'details') last = await scanBatch(deps(source, store, short), key);
      const meta = (await store.getReport(key))?.report.meta;
      expect(meta && scanHealth(meta).degraded).toBe(true);
    });
  });

  describe('hidden 429s and goals as a secondary input (live 9 Dec ~16:10Z, D14)', () => {
    // A wrapped 429 asks for 30 s, which never fits a short batch: core calls end the batch and
    // resume; goal lookups give up on that item instead.
    const rl = (onNoRoom: CallPolicy['onNoRoom']) => ({
      ...instantPolicy(onNoRoom),
      rateLimitMs: [30_000],
    });
    const site = (
      opts: FakeOptions,
      extra: Partial<ConstructorParameters<typeof TwgGraphSource>[0]> = {},
    ) =>
      new TwgGraphSource({
        call: fakeGraph(opts),
        rest: new RestGraphSource(fakeRest(opts)),
        cloudId: CLOUD,
        policy: rl,
        ...extra,
      });
    const short = { maxRequests: 20, maxMs: 10_000 };
    const goalLinked = (r: TeamReport | undefined, key: string) =>
      Boolean(
        r?.ranked
          .find((x) => x.key === key)
          ?.factors.some((f) => f.kind === 'goal' && f.contribution > 0),
      );

    it('reads the live text as a rate limit, and extension forms too', () => {
      expect(classify(200, WRAPPED_429)).toBe('rate-limit');
      expect(classify(200, 'failed', [{ statusCode: 429 }])).toBe('rate-limit');
      expect(classify(200, 'failed', [{ errorType: 'RATE_LIMITED' }])).toBe('rate-limit');
      expect(classify(200, 'The underlying service status code is: 503')).toBe('transient');
      expect(classify(200, 'failed', [{ statusCode: 503 }])).toBe('transient');
      expect(classify(200, 'The underlying service status code is: 404')).toBe('permanent');
    });

    it('a storm of wrapped 429s on core calls mid-scan: waits, resumes, completes, not degraded', async () => {
      const d = deps(
        site({ wrapped429: { from: 3, count: 6, field: 'jiraWorkItemComments' } }),
        new MemoryStore(),
        short,
      );
      const steps = await runToEnd(d);
      expect(steps.filter((x) => x.resumeInMs).length).toBeGreaterThanOrEqual(3);
      expect(steps.at(-1)).toMatchObject({ status: 'done', error: null });
      const meta = (await (d.store as MemoryStore).getReport(key))?.report.meta;
      expect(meta && scanHealth(meta)).toMatchObject({ degraded: false, note: null });
    });

    it('goals failing after retries: complete, not degraded, last good scan’s goals reused', async () => {
      const store = new MemoryStore();
      await runToEnd(deps(twg(), store));
      expect(goalLinked((await store.getReport(key))?.report, 'PAY-1')).toBe(true);
      const d = deps(
        site({ wrapped429: { from: 0, count: 100_000, field: 'jiraWorkItemGoals' } }),
        store,
      );
      const steps = await runToEnd(d);
      expect(steps.at(-1)).toMatchObject({ status: 'done', error: null });
      const stored = await store.getReport(key);
      const health = stored && scanHealth(stored.report.meta);
      expect(stored?.degradedRun).toBeUndefined();
      expect(health?.degraded).toBe(false);
      expect(health?.note).toMatch(
        /^Complete, goals not refreshed: .*from your last complete scan\.$/,
      );
      expect(stored?.report.meta.failedRequestIds).toEqual([]);
      expect(goalLinked(stored?.report, 'PAY-1')).toBe(true);
    });

    it('with no earlier scan, unknown goals count as not goal-linked, and the note says so', async () => {
      const store = new MemoryStore();
      const d = deps(
        site({ wrapped429: { from: 0, count: 100_000, field: 'jiraWorkItemGoals' } }),
        store,
      );
      await runToEnd(d);
      const stored = await store.getReport(key);
      const health = stored && scanHealth(stored.report.meta);
      expect(health?.degraded).toBe(false);
      expect(health?.note).toMatch(/count as not goal-linked for now\.$/);
      expect(goalLinked(stored?.report, 'PAY-1')).toBe(false);
    });

    it('caches goal lookups per item for 24 h: a rescan the same day makes no goal calls', async () => {
      const kv = new MemoryKv();
      let t = REF.getTime();
      const cache = kvGoalCache(kv, 'lead', () => t);
      const run = async () => {
        const call = fakeGraph();
        const source = new TwgGraphSource({
          call,
          rest: new RestGraphSource(fakeRest()),
          cloudId: CLOUD,
          policy: instantPolicy,
          goalCache: cache,
        });
        await runToEnd(deps(source));
        return call.calls.filter((c) => c === 'jiraWorkItemGoals').length;
      };
      const first = await run();
      expect(first).toBeGreaterThan(0);
      t += 23 * 3600_000;
      expect(await run()).toBe(0);
      t += 2 * 3600_000;
      expect(await run()).toBe(first);
    });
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
