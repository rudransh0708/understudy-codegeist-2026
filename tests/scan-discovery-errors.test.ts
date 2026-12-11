// Live 11 Dec (understudy-judge-test, PAY, ~50 items): "This space has more work than the scan
// could list in one step" twice, then the third try worked. Discovery has one call's budget
// (90 requests, 20 s); a plain "budget exhausted" used to mean "too much work" whatever ran out.
// Now the request cap alone is "too much work"; time (slow answers) and asked-for waits are
// transient: retried by the UI, then said plainly on the last try.
import { describe, expect, it } from 'vitest';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import {
  BudgetExhausted,
  classifyDiscovery,
  Meter,
  RateLimited,
  SlowAtlassian,
  TooMuchWork,
} from '../src/adapters/meter';
import type { GraphSource } from '../src/engine/ports';
import { DEFAULT_SETTINGS } from '../src/engine/settings';
import { SCAN_FAILED, startScan, type JobDeps } from '../src/scan/job';
import { CLOUD, fakeGraph, fakeIds, fakeRest, instantPolicy } from './helpers/fake-site';
import { MemoryStore } from './helpers/memory-store';

const key = { viewer: 'acc-viewer', projectId: '10000' };
const PAY = { jiraSpaceId: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', jiraSpaceKey: 'PAY' };
const deps = (source: GraphSource): JobDeps => ({
  source,
  store: new MemoryStore(),
  settings: DEFAULT_SETTINGS,
  now: () => new Date('2026-12-11T18:30:00Z'),
  newId: () => 'scan-1',
});
const throwing = (err: Error): GraphSource => ({
  source: 'twg',
  discover: async () => {
    throw err;
  },
  details: async () => {
    throw new Error('not reached');
  },
});

describe('discovery stops: too much work vs transient (live 11 Dec, PAY)', () => {
  it('the meter tells the three apart', () => {
    let t = 0;
    const meter = (max: number) => new Meter({ maxRequests: max, maxMs: 20_000 }, () => t);
    const full = meter(2);
    full.count(2);
    expect(classifyDiscovery(new BudgetExhausted(), full)).toBeInstanceOf(TooMuchWork);
    const waited = meter(90);
    waited.count(5);
    waited.askedToWait(30_000);
    const rl = classifyDiscovery(new BudgetExhausted(), waited);
    expect(rl).toBeInstanceOf(RateLimited);
    expect(rl).not.toBeInstanceOf(SlowAtlassian);
    expect((rl as RateLimited).waitMs).toBe(30_000);
    const slow = meter(90);
    slow.count(12);
    t = 21_000;
    const s = classifyDiscovery(new BudgetExhausted(), slow);
    expect(s).toBeInstanceOf(SlowAtlassian);
    expect((s as Error).message).toBe('discovery ran out of time: 12 requests in 21 s');
    // Anything else passes through untouched.
    const other = new Error('boom');
    expect(classifyDiscovery(other, slow)).toBe(other);
  });

  it('a slow graph during discovery is retried, not called "too much work"', async () => {
    // Every graph answer takes 4 s: the 20 s discovery budget runs out after a few requests.
    let t = 0;
    const call = fakeGraph();
    const slowCall: typeof call = Object.assign(
      async (...args: Parameters<typeof call>) => {
        t += 4000;
        return call(...args);
      },
      { calls: call.calls },
    );
    const source = new TwgGraphSource({
      call: slowCall,
      rest: new RestGraphSource(fakeRest()),
      cloudId: CLOUD,
      policy: instantPolicy,
      now: () => t,
    });
    const p = await startScan(deps(source), key, PAY);
    expect(p).toMatchObject({ status: 'failed', resumeInMs: 3000 });
    expect(p.error).toBe('Atlassian answered slowly, retrying in 3 s…');
    expect(p.error).not.toBe(SCAN_FAILED.tooBig);
  });

  it('only the request cap is "too much work", and it is not retried', async () => {
    const p = await startScan(deps(throwing(new TooMuchWork(90))), key, PAY);
    expect(p).toMatchObject({ status: 'failed', error: SCAN_FAILED.tooBig });
    expect(p.resumeInMs).toBeUndefined();
  });

  it('on the UI’s last try, a transient stop says so plainly instead of asking to wait again', async () => {
    const last = { ...PAY, lastTry: true };
    const slow = await startScan(deps(throwing(new SlowAtlassian(3000, 12, 21_000))), key, last);
    expect(slow).toMatchObject({ status: 'failed', error: SCAN_FAILED.slow });
    expect(slow.resumeInMs).toBeUndefined();
    const busy = await startScan(deps(throwing(new RateLimited(30_000))), key, last);
    expect(busy).toMatchObject({ status: 'failed', error: SCAN_FAILED.busy });
  });
});
