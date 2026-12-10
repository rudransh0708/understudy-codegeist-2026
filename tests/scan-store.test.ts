// The Forge SQL scan store keeps every StoredReport field across a write and a read. 10 Dec:
// the D15 baseline was dropped by putReport, so live coverage could never show "down X%"
// (the in-memory store used by other tests keeps whole objects, which hid it).
import { describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ reportBody: '', items: [] as string[] }));
vi.mock('@forge/sql', () => ({
  sql: {
    prepare: (query: string) => ({
      bindParams: (...params: unknown[]) => ({
        execute: async () => {
          if (query.startsWith('INSERT INTO scan_reports')) db.reportBody = String(params[6]);
          if (query.startsWith('INSERT INTO scan_items'))
            for (let i = 6; i < params.length; i += 7) db.items.push(String(params[i]));
          if (query.startsWith('SELECT scan_id, sample, reused, body FROM scan_reports'))
            return { rows: [{ scan_id: 's2', sample: 0, reused: 3, body: db.reportBody }] };
          if (query.startsWith('SELECT body FROM scan_items'))
            return { rows: db.items.map((body) => ({ body })) };
          return { rows: [] };
        },
      }),
    }),
  },
}));
vi.mock('@forge/kvs', () => ({ kvs: {}, WhereConditions: {} }));
vi.mock('../src/storage/migrations', () => ({ ensureSchema: async () => undefined }));

describe('ForgeScanStore', () => {
  it('keeps the D15 baseline and a degraded run with the report', async () => {
    const { ForgeScanStore } = await import('../src/storage/scan-store');
    const store = new ForgeScanStore();
    const key = { viewer: 'lead', projectId: '10001' };
    const report = {
      team: { id: 't', name: 'Payments' },
      referenceDate: '2026-12-14',
      ranked: [],
      meta: { fetchedAt: '2026-12-14T09:00:00Z', fallbacks: [] },
    } as never;
    const baseline = { date: '2026-12-13', load: 1.57 };
    const degradedRun = { scanId: 's3', finishedAt: '2026-12-14T10:00:00Z' } as never;
    await store.putReport(key, {
      scanId: 's2',
      report,
      reused: 3,
      sample: false,
      baseline,
      degradedRun,
    });
    const back = await store.getReport(key);
    expect(back?.baseline).toEqual(baseline);
    expect(back?.degradedRun).toEqual(degradedRun);
    expect(back?.report).not.toHaveProperty('baseline');
  });
});
