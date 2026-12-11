// The judge-site matrix (Step 5 Part A.4): judges install Understudy on their own sites, which
// look nothing like Northwind. Each case runs the real scan path (graph adapter, REST
// fallbacks, chunked job, Service) on a generated site and checks what the page would show:
// honest results, plain notes, no fake precision and no errors.
import { describe, expect, it } from 'vitest';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { AI_UNAVAILABLE, plainError } from '../src/app/errors';
import { estimateLeftMs, etaText } from '../src/app/eta';
import { Service } from '../src/app/service';
import type { VisibilityPort } from '../src/app/visibility';
import { allScores } from '../src/engine/analyze';
import type { GraphSnapshot } from '../src/engine/graph';
import { generateOrg, SITES } from './fixtures/synthetic';
import { CLOUD, fakeSite, instantPolicy, type FakeOptions } from './helpers/fake-site';
import { MemoryKv } from './helpers/memory-kv';
import { MemoryStore } from './helpers/memory-store';

const SPACES = { 'gen:space:GEN': '50000', 'gen:space:GENW': '60000' };
const GEN = { id: '50000', key: 'GEN' };
/** Each simulated call takes this long (D1 budgets are in time as well as requests). */
const CALL_MS = 300;

function siteFor(
  data: GraphSnapshot,
  opts: FakeOptions = {},
  extra: { visibility?: VisibilityPort } = {},
) {
  const site = fakeSite(data, SPACES);
  let clock = 0;
  let sent = 0;
  const service = new Service({
    store: new MemoryStore(),
    kv: new MemoryKv(),
    ...extra,
    source: () => {
      const g = site.fakeGraph(opts);
      const call: typeof g = Object.assign(
        async (d: string, v: Record<string, unknown>) => {
          clock += CALL_MS;
          sent++;
          return g(d, v);
        },
        { calls: g.calls },
      );
      const rest = site.fakeRest(opts);
      // REST calls cost time too: every request, graph or REST, takes CALL_MS and is counted.
      const timedRest = Object.fromEntries(
        Object.entries(rest).map(([k, f]) => [
          k,
          typeof f === 'function'
            ? async (...a: unknown[]) => {
                clock += CALL_MS;
                sent++;
                return (f as (...x: unknown[]) => unknown)(...a);
              }
            : f,
        ]),
      ) as typeof rest;
      return new TwgGraphSource({
        call,
        rest: new RestGraphSource(timedRest),
        cloudId: CLOUD,
        policy: instantPolicy,
        now: () => clock,
      });
    },
    now: () => new Date('2026-12-03T12:00:00Z'),
    newId: (() => {
      let n = 0;
      return () => `s${++n}`;
    })(),
  });
  /** Runs the scan as the page does, one resolver call at a time; records each call. */
  const scan = async (viewer = 'judge') => {
    const calls: { requests: number; ms: number }[] = [];
    let before = clock;
    let sentBefore = sent;
    let p = await service.start(viewer, GEN, false);
    calls.push({ requests: sent - sentBefore, ms: clock - before });
    while (p.status === 'details') {
      before = clock;
      sentBefore = sent;
      p = await service.batch(viewer, GEN);
      calls.push({ requests: sent - sentBefore, ms: clock - before });
    }
    return { p, calls, results: await service.results(viewer, GEN) };
  };
  return { service, scan };
}

describe('judge-site matrix', () => {
  it('a. empty site: the sample stays up, with what Understudy needs', async () => {
    const { service, scan } = siteFor(generateOrg(SITES.empty));
    // Before a scan: the sample, never an empty screen.
    expect(await service.results('judge', GEN)).toMatchObject({ source: 'sample', sample: true });
    const { p, results } = await scan();
    expect(p.status).toBe('done');
    expect(results.report?.ranked).toEqual([]);
    expect(results.report?.readiness).toMatchObject({ level: 'empty' });
    expect(results.report?.readiness?.notes[0]).toMatch(
      /Nothing to score in GEN yet\. Understudy needs live work.*Northwind sample/,
    );
  });

  it('b. tiny site: real numbers, an honest "small team" note, no team-wide factors', async () => {
    const { results } = await siteFor(generateOrg(SITES.tiny)).scan();
    const r = results.report;
    expect(allScores(r ?? { ranked: [] }).length).toBeGreaterThan(0);
    expect(r?.readiness).toMatchObject({ level: 'small', hideTeamFactors: true, people: 2 });
    expect(r?.readiness?.notes.join(' ')).toMatch(/Small team \(2 people\).*hidden/);
  });

  it('c. no Atlassian Teams: falls back to the people in the project, and says so', async () => {
    const { results } = await siteFor(generateOrg(SITES.jiraOnly), { noTeams: true }).scan();
    const r = results.report;
    expect(r?.ranked.length).toBeGreaterThan(0);
    expect(r?.readiness?.approximatedTeam).toBe(true);
    expect(r?.readiness?.notes.join(' ')).toMatch(/No Atlassian team is linked to GEN/);
    expect(r?.meta.fallbacks.some((f) => /no team is linked/.test(f.reason))).toBe(true);
  });

  it('d. Jira-only site: docs features are explained, not broken', async () => {
    const { p, results } = await siteFor(generateOrg(SITES.jiraOnly), {
      confluence: false,
    }).scan();
    expect(p.status).toBe('done');
    const r = results.report;
    expect(r?.readiness).toMatchObject({ hasDocs: false, level: 'ok' });
    expect(r?.readiness?.notes.join(' ')).toMatch(
      /No Confluence space is linked.*Jira comments only/,
    );
    expect(r?.ranked.every((row) => row.docs.length === 0)).toBe(true);
  });

  it(
    'e. large project (2,380 items, 60 people): every call within D1, progress and a time estimate',
    { timeout: 600_000 },
    async () => {
      const { p, calls, results } = await siteFor(generateOrg(SITES.large)).scan();
      expect(p.status).toBe('done');
      expect(p.total).toBeGreaterThan(200);
      // D1: ≤ 90 requests per call; time ≤ 20 s for discovery, ≤ 12.5 s per batch (simulated).
      const [discovery, ...batches] = calls;
      expect(discovery?.requests).toBeLessThanOrEqual(90);
      expect(discovery?.ms).toBeLessThanOrEqual(20_000);
      for (const b of batches) {
        expect(b.requests).toBeLessThanOrEqual(90);
        expect(b.ms).toBeLessThanOrEqual(12_500);
      }
      // Recorded in docs/judging.md (simulated at 300 ms per call).
      const totalMs = calls.reduce((s, c) => s + c.ms, 0);
      if (process.env.RECORD_LARGE)
        process.stderr.write(
          `LARGE items=${p.total} calls=${calls.length} requests=${calls.reduce((n, c) => n + c.requests, 0)} discovery=${JSON.stringify(discovery)} maxBatchReq=${Math.max(...batches.map((b) => b.requests))} maxBatchMs=${Math.max(...batches.map((b) => b.ms))} totalSimulatedS=${Math.round(totalMs / 1000)}\n`,
        );
      expect(calls.reduce((n, c) => n + c.requests, 0)).toBeGreaterThan(1000);
      expect(totalMs).toBeGreaterThan(0);
      expect(results.report?.readiness?.level).toBe('ok');
      expect(results.report?.meta.fallbacks.map((f) => f.reason).join(' ')).toMatch(
        /large space: more than 300 work items in GEN.*large team: 60 people/s,
      );
      // The time estimate: from the pace so far, in plain words.
      const start = Date.parse('2026-12-03T12:00:00Z');
      const half = { total: 2000, done: 1000, startedAt: new Date(start).toISOString() };
      expect(etaText(estimateLeftMs(half, start + 120_000))).toBe('about 2 minutes left');
      expect(estimateLeftMs({ ...half, done: 10 }, start + 1000)).toBeNull();
    },
  );

  it('f. a viewer without access to some items sees only what they can open', async () => {
    const data = generateOrg(SITES.jiraOnly);
    const site = fakeSite(data, SPACES);
    const firstEpic = data.items.find((i) => i.kind === 'epic');
    const hiddenId = site.fakeIds.issueIds.get(firstEpic?.id ?? '') ?? '';
    const visibility: VisibilityPort = {
      issueIdsInProject: async () =>
        new Set([...site.fakeIds.issueIds.values()].filter((id) => id !== hiddenId)),
      visiblePages: async (ids) => new Set(ids),
    };
    const { service, scan } = siteFor(data, {}, { visibility });
    await scan('author');
    const other = await service.results('other', GEN);
    expect(other).toMatchObject({ source: 'shared', someHidden: true });
    expect(JSON.stringify(other.report)).not.toContain(firstEpic?.title ?? '?');
  });

  it('g. graph unavailable: the scan finishes on REST and says so; AI off: plain message', async () => {
    const { p, results } = await siteFor(generateOrg(SITES.jiraOnly), { failRate: 1 }).scan();
    expect(p.status).toBe('done');
    expect(results.report?.ranked.length).toBeGreaterThan(0);
    expect(results.health?.graphShare).toBe(0);
    expect(results.health?.degraded).toBe(true);
    // AI not consented or failing: briefs say so in plain words (handover-service test drives
    // the real path); everything else is unaffected.
    expect(plainError(new Error('Model claude-sonnet-5-5 is not active')).summary).toBe(
      AI_UNAVAILABLE,
    );
  });
});
