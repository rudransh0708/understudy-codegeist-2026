import { describe, expect, it } from 'vitest';
import { BudgetExhausted, Meter } from '../src/adapters/meter';
import { RestGraphSource } from '../src/adapters/rest';
import { fetchAll, type GraphCall } from '../src/adapters/twg/connection';
import { classify, Pacer, retryAfterMs, type CallPolicy } from '../src/adapters/twg/pacing';
import { QUERIES } from '../src/adapters/twg/queries';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { Service, type KeyValue } from '../src/app/service';
import { CLOUD, fakeGraph, fakeIds, fakeRest } from './helpers/fake-site';
import { MemoryStore } from './helpers/memory-store';

const DOWN = 'Permission checks are temporarily unavailable. Please retry after a short delay.';
const LIMIT =
  'Rate limit exceeded for this request. Please reduce your request rate and try again.';
const field = QUERIES.userAssigned.field;
const ok = {
  status: 200,
  body: { data: { [field]: { edges: [{ node: { id: 'x' } }], pageInfo: { hasNextPage: false } } } },
  ids: {},
};
const err = (message: string, n: number, extra = {}) => ({
  status: 200,
  body: { errors: [{ message }] },
  ids: { request_id: `r${n}` },
  ...extra,
});

/** A fake clock: sleeping moves time, so budgets and gaps are exact. */
function clock() {
  let t = 0;
  const waits: number[] = [];
  return {
    now: () => t,
    waits,
    policy: (
      onNoRoom: CallPolicy['onNoRoom'] = 'split',
      pacer = new Pacer(() => t),
    ): CallPolicy => ({
      transientMs: [500, 1500],
      rateLimitMs: [2000, 5000, 10_000],
      jitter: () => 1,
      sleep: async (ms) => {
        waits.push(ms);
        t += ms;
      },
      pacer,
      onNoRoom,
    }),
  };
}

function graph(script: (typeof ok | ReturnType<typeof err>)[]) {
  let n = 0;
  const call: GraphCall = async () => script[n++] ?? ok;
  return { call, calls: () => n };
}
const budget = (c: ReturnType<typeof clock>, maxMs = 12_500) =>
  new Meter({ maxRequests: 90, maxMs }, c.now);

describe('graph retries and rate limits', () => {
  it('retries a transient failure after 0.5 s and 1.5 s, logging nothing when it recovers', async () => {
    const c = clock();
    const failed: string[] = [];
    const g = graph([err(DOWN, 1), err(DOWN, 2), ok]);
    const r = await fetchAll(g.call, QUERIES.userAssigned, 'in', budget(c), failed, c.policy());
    expect(r.ok).toBe(true);
    expect(c.waits).toEqual([500, 1500]);
    expect(failed).toEqual([]);
  });

  it('backs off 2 s, 5 s, 10 s on a 429 burst, then succeeds', async () => {
    const c = clock();
    const g = graph([err(LIMIT, 1), err(LIMIT, 2), err(LIMIT, 3), ok]);
    const m = budget(c, 30_000);
    const r = await fetchAll(g.call, QUERIES.userAssigned, 'in', m, [], c.policy());
    expect(r.ok).toBe(true);
    expect(c.waits).toEqual([2000, 5000, 10_000]);
    expect(m.requests).toBe(4);
  });

  it('honours Retry-After when the gateway sends it', async () => {
    const c = clock();
    const g = graph([{ ...err(LIMIT, 1), status: 429, retryAfter: '7' } as never, ok]);
    await fetchAll(g.call, QUERIES.userAssigned, 'in', budget(c), [], c.policy());
    expect(c.waits).toEqual([7000]);
    expect(retryAfterMs('Wed, 09 Dec 2026 10:00:05 GMT', Date.parse('2026-12-09T10:00:00Z'))).toBe(
      5000,
    );
    expect(retryAfterMs(null)).toBeUndefined();
  });

  it('adds jitter so retries do not line up', async () => {
    const c = clock();
    const policy = { ...c.policy(), jitter: () => 1.15 };
    const g = graph([err(LIMIT, 1), ok]);
    await fetchAll(g.call, QUERIES.userAssigned, 'in', budget(c), [], policy);
    expect(c.waits).toEqual([2300]);
  });

  it('widens the gap between calls after a rate limit and narrows it on success', () => {
    let t = 0;
    const p = new Pacer(() => t);
    p.sent();
    expect(p.due()).toBe(0);
    p.rateLimited();
    expect(p.gapMs).toBe(500);
    p.rateLimited();
    p.rateLimited();
    p.rateLimited();
    expect(p.gapMs).toBe(4000);
    t = 1000;
    expect(p.due()).toBe(3000);
    for (let i = 0; i < 20; i++) p.succeeded();
    expect(p.gapMs).toBe(0);
    expect(p.due(250)).toBe(0);
  });

  it('splits the batch when a wait does not fit (phase 2), and nothing is logged as failed', async () => {
    const c = clock();
    const failed: string[] = [];
    const g = graph([err(LIMIT, 1), err(LIMIT, 2), ok]);
    await expect(
      fetchAll(g.call, QUERIES.userAssigned, 'in', budget(c, 8000), failed, c.policy('split')),
    ).rejects.toBeInstanceOf(BudgetExhausted);
    expect(c.waits).toEqual([2000]);
    expect(failed).toEqual([]);
  });

  it('fails only that query in discovery, saying why', async () => {
    const c = clock();
    const failed: string[] = [];
    const g = graph([err(LIMIT, 1), err(LIMIT, 2), ok]);
    const r = await fetchAll(
      g.call,
      QUERIES.userAssigned,
      'in',
      budget(c, 8000),
      failed,
      c.policy('fail'),
    );
    expect(r).toEqual({ ok: false, error: `${LIMIT} (no time left in this call to wait 5000 ms)` });
    expect(failed).toEqual(['r2']);
  });

  it('does not retry a permanent error', async () => {
    const c = clock();
    const g = graph([err('User is not permitted to query this organization', 1), ok]);
    const r = await fetchAll(g.call, QUERIES.userAssigned, 'in', budget(c), [], c.policy());
    expect(r.ok).toBe(false);
    expect(g.calls()).toBe(1);
  });

  it('classifies failures', () => {
    expect(classify(200, LIMIT)).toBe('rate-limit');
    expect(classify(429, '')).toBe('rate-limit');
    expect(classify(200, DOWN)).toBe('transient');
    expect(classify(503, '')).toBe('transient');
    expect(classify(200, 'Not permitted to query this organization')).toBe('permanent');
  });
});

describe('a 429 burst during a real scan', () => {
  it('finishes the scan without a degraded result, spreading the pages over more batches', async () => {
    const PAY = { id: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', key: 'PAY' };
    const c = clock();
    const pacer = new Pacer(c.now);
    // Every page-contributors query is rate limited twice before it answers (live, 8 Dec).
    const limited = new Map<string, number>();
    const site = fakeGraph();
    const call: GraphCall = async (document, variables) => {
      if (document.includes('confluencePageContributors')) {
        const k = String(variables.input);
        const n = limited.get(k) ?? 0;
        if (n < 2) {
          limited.set(k, n + 1);
          return err(LIMIT, n) as never;
        }
      }
      return site(document, variables);
    };
    let id = 0;
    const kv: KeyValue = { get: async () => undefined, set: async () => undefined };
    const service = new Service({
      store: new MemoryStore(),
      kv,
      source: () =>
        new TwgGraphSource({
          call,
          rest: new RestGraphSource(fakeRest()),
          cloudId: CLOUD,
          now: c.now,
          policy: (onNoRoom) => c.policy(onNoRoom, pacer),
        }),
      now: () => new Date('2026-12-08T16:00:00Z'),
      newId: () => `s${++id}`,
    });
    let p = await service.start('lead', PAY, false);
    while (p.status === 'details') p = await service.batch('lead', PAY);
    expect(p.status).toBe('done');
    expect(p.batches).toBeGreaterThan(1);
    const r = await service.results('lead', PAY);
    expect(r.health).toMatchObject({ degraded: false, failedGraphCalls: 0 });
    expect(r.report?.meta.fallbacks.filter((f) => f.kind === 'fallback')).toEqual([]);
    expect(r.report?.ranked[0]?.key).toBe('PAY-1');
    expect(c.waits.filter((w) => w >= 2000).length).toBeGreaterThan(0);
  });
});
