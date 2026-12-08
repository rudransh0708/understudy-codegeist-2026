import { describe, expect, it } from 'vitest';
import { Meter } from '../src/adapters/meter';
import { fetchAll, isTransient, type GraphCall } from '../src/adapters/twg/connection';
import { QUERIES } from '../src/adapters/twg/queries';

const DOWN = 'Permission checks are temporarily unavailable. Please retry after a short delay.';
const field = QUERIES.userAssigned.field;
const ok = {
  status: 200,
  body: { data: { [field]: { edges: [{ node: { id: 'x' } }], pageInfo: { hasNextPage: false } } } },
  ids: {},
};
const down = (n: number) => ({
  status: 200,
  body: { errors: [{ message: DOWN }] },
  ids: { request_id: `r${n}` },
});

function graph(script: ('ok' | 'down' | 'denied')[]) {
  let n = 0;
  const call: GraphCall = async () => {
    const step = script[n++] ?? 'ok';
    if (step === 'ok') return ok;
    if (step === 'down') return down(n);
    return {
      status: 200,
      body: { errors: [{ message: 'Not permitted' }] },
      ids: { request_id: `r${n}` },
    };
  };
  return { call, calls: () => n };
}

const waits: number[] = [];
const retry = { delaysMs: [500, 1500], sleep: async (ms: number) => void waits.push(ms) };
const meter = () => new Meter({ maxRequests: 90, maxMs: 12_500 });

describe('graph retries', () => {
  it('retries a transient failure with backoff and logs nothing when it recovers', async () => {
    waits.length = 0;
    const g = graph(['down', 'down', 'ok']);
    const failed: string[] = [];
    const m = meter();
    const r = await fetchAll(g.call, QUERIES.userAssigned, 'in', m, failed, retry);
    expect(r.ok).toBe(true);
    expect(waits).toEqual([500, 1500]);
    expect(failed).toEqual([]);
    expect(m.requests).toBe(3);
  });

  it('gives up after two retries and logs the last request id', async () => {
    const g = graph(['down', 'down', 'down', 'ok']);
    const failed: string[] = [];
    const r = await fetchAll(g.call, QUERIES.userAssigned, 'in', meter(), failed, retry);
    expect(r).toEqual({ ok: false, error: DOWN });
    expect(failed).toEqual(['r3']);
    expect(g.calls()).toBe(3);
  });

  it('does not retry a permanent error', async () => {
    const g = graph(['denied', 'ok']);
    const r = await fetchAll(g.call, QUERIES.userAssigned, 'in', meter(), [], retry);
    expect(r.ok).toBe(false);
    expect(g.calls()).toBe(1);
  });

  it('counts retries against the budget', async () => {
    const g = graph(['down', 'down', 'ok']);
    const m = new Meter({ maxRequests: 2, maxMs: 12_500 });
    await expect(fetchAll(g.call, QUERIES.userAssigned, 'in', m, [], retry)).rejects.toThrow();
  });

  it('knows which failures are transient', () => {
    expect(isTransient(200, DOWN)).toBe(true);
    expect(isTransient(503, '')).toBe(true);
    expect(isTransient(429, '')).toBe(true);
    expect(isTransient(200, 'Not permitted to query this organization')).toBe(false);
  });
});
