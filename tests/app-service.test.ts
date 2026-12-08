import { describe, expect, it } from 'vitest';
import { RestGraphSource } from '../src/adapters/rest';
import { TwgGraphSource } from '../src/adapters/twg/source';
import { staleSince } from '../src/app/contract';
import { Service, type KeyValue } from '../src/app/service';
import { CLOUD, fakeGraph, fakeIds, fakeRest, instantPolicy } from './helpers/fake-site';
import { MemoryStore } from './helpers/memory-store';

const PAY = { id: fakeIds.SPACE_IDS['nw:space:PAY'] ?? '', key: 'PAY' };
class MemoryKv implements KeyValue {
  m = new Map<string, unknown>();
  async get<T>(k: string) {
    return this.m.get(k) as T | undefined;
  }
  async set(k: string, v: unknown) {
    this.m.set(k, v);
  }
}

function make(now = new Date('2026-12-03T12:00:00Z')) {
  let n = 0;
  const kv = new MemoryKv();
  const store = new MemoryStore();
  const service = new Service({
    store,
    kv,
    source: () =>
      new TwgGraphSource({
        call: fakeGraph(),
        rest: new RestGraphSource(fakeRest()),
        cloudId: CLOUD,
        policy: instantPolicy,
      }),
    now: () => now,
    newId: () => `s${++n}`,
  });
  return { service, kv, store };
}

describe('Understudy service (resolver logic)', () => {
  it('shows the sample report before any scan, then the viewer’s own scan, and ends sample mode', async () => {
    const { service, kv } = make();
    const first = await service.results('viewer-a', PAY);
    expect(first).toMatchObject({
      sample: true,
      staleSince: null,
      progress: null,
      overloadCap: 15,
    });
    expect(first.report?.ranked[0]?.title).toBe('Billing retries');
    expect(first.report?.meta.sourceCounts.fixture).toBeGreaterThan(0);

    let p = await service.start('viewer-a', PAY, false);
    while (p.status === 'details') p = await service.batch('viewer-a', PAY);
    expect(p.status).toBe('done');
    expect(kv.m.get('sampleMode')).toBe(false);

    const own = await service.results('viewer-a', PAY);
    expect(own).toMatchObject({ sample: false, progress: { status: 'done' } });
    expect(own.report?.ranked[0]?.key).toBe('PAY-1');
    // Another viewer never sees viewer-a's cache (D1), and sample mode is over.
    expect((await service.results('viewer-b', PAY)).report).toBeNull();
  });

  it('stores the overload cap per project and rejects invalid values', async () => {
    const { service } = make();
    await service.saveSettings(PAY.id, 8);
    expect((await service.results('v', PAY)).overloadCap).toBe(8);
    await expect(service.saveSettings(PAY.id, 0)).rejects.toThrow(/whole number/);
    await expect(service.saveSettings(PAY.id, 2.5)).rejects.toThrow(/whole number/);
  });

  it('labels scores stale seven days after the scan', () => {
    expect(staleSince('2026-12-01T10:00:00Z', new Date('2026-12-07T10:00:00Z'))).toBeNull();
    expect(staleSince('2026-12-01T10:00:00Z', new Date('2026-12-09T10:00:00Z'))).toBe('2026-12-08');
    expect(staleSince('nonsense', new Date())).toBeNull();
  });
});
