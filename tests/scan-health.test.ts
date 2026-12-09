import { describe, expect, it } from 'vitest';
import { MemoryJira } from './helpers/memory-jira';
import { sourceOf } from '../src/actions/inputs';
import { RestGraphSource } from '../src/adapters/rest';
import { Pacer, type CallPolicy } from '../src/adapters/twg/pacing';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { HandoverService } from '../src/app/handover';
import { Service, type KeyValue } from '../src/app/service';
import { allScores } from '../src/engine/analyze';
import type { SnapshotMeta } from '../src/engine/types';
import { scanHealth } from '../src/scan/health';
import { CLOUD, fakeGraph, fakeIds, fakeRest } from './helpers/fake-site';
import { MemoryBriefs, MemoryConsents, MemoryPlans } from './helpers/memory-handover';
import { MemoryKv } from './helpers/memory-kv';
import { MemoryStore } from './helpers/memory-store';

const PAY = { id: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', key: 'PAY' };
const LEAD = 'acc-omar';
const noWait = (onNoRoom: CallPolicy['onNoRoom']): CallPolicy => ({
  transientMs: [],
  rateLimitMs: [],
  jitter: () => 1,
  sleep: async () => undefined,
  pacer: new Pacer(),
  onNoRoom,
});

const meta = (twg: number, rest: number, failed = 0): SnapshotMeta => ({
  fetchedAt: '2026-12-08T11:05:00Z',
  referenceDate: '2026-12-08',
  sourceCounts: { twg, rest, fixture: 0, consent: 0 },
  fallbacks: failed
    ? [
        {
          kind: 'fallback',
          signal: 'scan',
          count: 1,
          reason: 'Permission checks are temporarily unavailable.; more',
        },
      ]
    : [],
  durationMs: 0,
  failedRequestIds: Array.from({ length: failed }, (_, i) => `r${i}`),
  requests: 1,
});

describe('scan health', () => {
  it('calls a scan degraded when graph calls failed', () => {
    expect(scanHealth(meta(134, 40))).toMatchObject({ degraded: false, why: null });
    expect(scanHealth(meta(0, 160, 2))).toMatchObject({
      degraded: true,
      graphShare: 0,
      why: '2 Teamwork Graph calls failed: Permission checks are temporarily unavailable.',
    });
  });

  it('or when the graph share fell 20 points below the last good scan', () => {
    expect(scanHealth(meta(50, 50), meta(134, 40)).why).toBe(
      'graph share 50%, down from 77% in the last good scan',
    );
    expect(scanHealth(meta(120, 50), meta(134, 40)).degraded).toBe(false);
  });

  it('never calls the sample degraded', () => {
    const m = { ...meta(0, 0), sourceCounts: { twg: 0, rest: 0, fixture: 90, consent: 0 } };
    expect(scanHealth(m)).toMatchObject({ graphShare: null, degraded: false });
  });
});

function site() {
  let now = new Date('2026-12-07T12:00:00Z');
  let n = 0;
  let down = false;
  const scans = new MemoryStore();
  const consents = new MemoryConsents();
  const service = new Service({
    store: scans,
    kv: { get: async () => undefined, set: async () => undefined } satisfies KeyValue,
    source: () =>
      new TwgGraphSource({
        // Down: every curated query fails; discovery and edges fall back to REST.
        call: fakeGraph(down ? { failRate: 1 } : {}),
        rest: new RestGraphSource(fakeRest()),
        cloudId: CLOUD,
        policy: noWait,
      }),
    now: () => now,
    newId: () => `s${++n}`,
    consents: (p) => consents.forProject(p),
  });
  const handover = new HandoverService({
    scans,
    consents,
    plans: new MemoryPlans(),
    briefs: new MemoryBriefs(),
    model: () => Promise.reject(new Error('unused')),
    description: async () => '',
    page: () => Promise.reject(new Error('no pages in this test')),
    pageComments: () => Promise.reject(new Error('no pages in this test')),
    jira: new MemoryJira(),
    kv: new MemoryKv(),
    now: () => now,
  });
  const scan = async () => {
    let p = await service.start(LEAD, PAY, false);
    while (p.status === 'details') p = await service.batch(LEAD, PAY);
    return service.results(LEAD, PAY);
  };
  return {
    service,
    handover,
    scan,
    scans,
    consents,
    setDown: (d: boolean) => (down = d),
    nextDay: () => (now = new Date(now.getTime() + 86_400_000)),
  };
}

describe('a degraded scan never shows fake progress', () => {
  it('keeps the last good scan as the view, with a banner, and its data for briefs', async () => {
    const s = site();
    const good = await s.scan();
    expect(good.health?.degraded).toBe(false);
    const pay1 = good.report?.ranked[0];
    s.nextDay();
    s.setDown(true);
    const after = await s.scan();
    expect(after.degradedRun?.health.degraded).toBe(true);
    expect(after.degradedRun?.health.why).toMatch(/Teamwork Graph calls? failed/);
    // Still the good scan: same scores, no "before", and its discovery still there.
    expect(after.health?.degraded).toBe(false);
    expect(after.report?.ranked[0]).toMatchObject({ key: pay1?.key, F: pay1?.F });
    expect(after.report?.ranked.some((r) => r.before)).toBe(false);
    const stored = await s.scans.getReport({ viewer: LEAD, projectId: PAY.id });
    expect(await s.scans.getDiscovery(stored?.scanId ?? '')).not.toBeNull();
    const unit = await s.handover.unitFor(LEAD, PAY, 'PAY-1');
    const view = await s.handover.view(LEAD, PAY, unit);
    expect(view.scan.degradedRun?.why).toMatch(/failed/);
    expect(sourceOf(view, 'PAY', new Date(`${view.scan.scoredOn}T12:00:00Z`))).toMatch(
      /from the Teamwork Graph, read as you\)\. A later scan on 2026-12-08 was incomplete because Atlassian’s Teamwork Graph was temporarily unavailable, so this is the last complete scan\.$/,
    );

    // The graph is back: a good scan replaces it and the banner goes.
    s.nextDay();
    s.setDown(false);
    const back = await s.scan();
    expect(back.degradedRun).toBeNull();
    expect(back.health?.degraded).toBe(false);
  });

  it('shows a first scan that is degraded, flagged, without "before"', async () => {
    const s = site();
    s.setDown(true);
    const r = await s.scan();
    expect(r.health).toMatchObject({ degraded: true, graphShare: 0 });
    expect(r.degradedRun).toBeNull();
    const unit = allScores(r.report ?? { ranked: [] }).find((x) => x.key === 'PAY-1')?.id ?? '';
    const view = await s.handover.view(LEAD, PAY, unit);
    expect(view.scan.degraded).toBe(true);
    expect(sourceOf(view, 'PAY', new Date(`${view.scan.scoredOn}T12:00:00Z`))).toMatch(
      /0% from the Teamwork Graph.*temporarily unavailable during this scan.*less fragile than it is\.$/,
    );

    // A good scan after it is not compared with it (like with like).
    s.nextDay();
    s.setDown(false);
    const good = await s.scan();
    expect(good.health?.degraded).toBe(false);
    expect(good.report?.ranked.some((x) => x.before)).toBe(false);
  });

  it('still shows a real change between two good scans', async () => {
    const s = site();
    await s.scan();
    const unit = await s.handover.unitFor(LEAD, PAY, 'PAY-1');
    await s.handover.ask(LEAD, PAY, unit, 'acc-sam');
    await s.handover.answer('acc-sam', PAY.id, unit, 'pledged');
    s.nextDay();
    const r = await s.scan();
    const row = r.report?.ranked.find((x) => x.key === 'PAY-1');
    expect(row?.before?.F).toBeGreaterThan(row?.F ?? 1);
  });
});
