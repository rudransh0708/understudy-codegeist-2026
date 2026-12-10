// ScanStore on Forge: scan state in KVS (small, updated per batch), everything else in Forge SQL
// (D5). Writes are upserts so a retried batch is harmless.
// KVS:  https://developer.atlassian.com/platform/forge/storage-reference/kvs/
// SQL:  https://developer.atlassian.com/platform/forge/storage-reference/sql-api/
// Limits (1 MiB request, 4 MiB response): https://developer.atlassian.com/platform/forge/limits-sql/
import { kvs } from '@forge/kvs';
import { sql } from '@forge/sql';
import type { ItemScore } from '../engine/analyze';
import type { LoadPoint } from '../engine/coverage';
import type { Discovery } from '../engine/ports';
import type { DegradedRun, ScanKey, ScanState, ScanStore, StoredReport } from '../scan/job';
import type { DetailRow } from '../scan/split';
import { ensureSchema } from './migrations';

/** Rows cached before docs were attached to their items (7 Dec) have no `docs` or `ownF`. */
const withDocs = (s: ItemScore): ItemScore => ({ ...s, docs: s.docs ?? [], ownF: s.ownF ?? s.F });

type Summary = Omit<StoredReport['report'], 'ranked'>;
// Reports cached before 7 Dec log every REST use without a kind: they were all called fallbacks.
const withKinds = (r: Summary): Summary => ({
  ...r,
  meta: {
    ...r.meta,
    fallbacks: r.meta.fallbacks.map((f) => ({ ...f, kind: f.kind ?? 'fallback' })),
  },
});

const stateKey = (k: ScanKey) => `scan:${k.viewer}:${k.projectId}`;
/** Rows per multi-row INSERT: far below the 1 MiB request limit for Northwind-sized rows. */
const CHUNK = 40;

const chunks = <T>(xs: readonly T[], n = CHUNK) =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const placeholders = (rows: number, cols: number) =>
  Array.from({ length: rows }, () => `(${Array(cols).fill('?').join(', ')})`).join(', ');

export class ForgeScanStore implements ScanStore {
  async getState(k: ScanKey) {
    return (await kvs.get<ScanState>(stateKey(k))) ?? null;
  }

  async setState(k: ScanKey, s: ScanState) {
    await kvs.set(stateKey(k), s);
  }

  async putDiscovery(scanId: string, d: Discovery) {
    await ensureSchema();
    await sql
      .prepare(
        'INSERT INTO scan_discovery (scan_id, created_at, body) VALUES (?, CURRENT_TIMESTAMP, ?) ' +
          'ON DUPLICATE KEY UPDATE body = VALUES(body)',
      )
      .bindParams(scanId, JSON.stringify(d))
      .execute();
  }

  async getDiscovery(scanId: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ body: string }>('SELECT body FROM scan_discovery WHERE scan_id = ?')
      .bindParams(scanId)
      .execute();
    const body = r.rows[0]?.body;
    return body ? (JSON.parse(body) as Discovery) : null;
  }

  async putRows(scanId: string, rows: Map<string, DetailRow>) {
    await ensureSchema();
    for (const part of chunks([...rows])) {
      await sql
        .prepare(
          `INSERT INTO scan_rows (scan_id, target_id, body) VALUES ${placeholders(part.length, 3)} ` +
            'ON DUPLICATE KEY UPDATE body = VALUES(body)',
        )
        .bindParams(...part.flatMap(([id, row]) => [scanId, id, JSON.stringify(row)]))
        .execute();
    }
  }

  async copyRows(from: string, to: string, ids: readonly string[]) {
    const rows = await this.getRows(from);
    const keep = new Map([...rows].filter(([id]) => ids.includes(id)));
    if (keep.size) await this.putRows(to, keep);
    return keep.size;
  }

  async getRows(scanId: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ target_id: string; body: string }>(
        'SELECT target_id, body FROM scan_rows WHERE scan_id = ?',
      )
      .bindParams(scanId)
      .execute();
    return new Map(r.rows.map((x) => [x.target_id, JSON.parse(x.body) as DetailRow]));
  }

  async putReport(k: ScanKey, r: StoredReport) {
    await ensureSchema();
    const { ranked, ...summary } = r.report;
    await sql
      .prepare(
        'INSERT INTO scan_reports (viewer, project_id, scan_id, fetched_at, sample, reused, body) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE scan_id = VALUES(scan_id), ' +
          'fetched_at = VALUES(fetched_at), sample = VALUES(sample), reused = VALUES(reused), ' +
          'body = VALUES(body)',
      )
      .bindParams(
        k.viewer,
        k.projectId,
        r.scanId,
        summary.meta.fetchedAt,
        r.sample,
        r.reused,
        // A degraded run and the D15 baseline ride in the same JSON body: no schema change.
        JSON.stringify({
          ...summary,
          ...(r.degradedRun && { degradedRun: r.degradedRun }),
          ...(r.baseline && { baseline: r.baseline }),
        }),
      )
      .execute();
    await sql
      .prepare('DELETE FROM scan_items WHERE viewer = ? AND project_id = ?')
      .bindParams(k.viewer, k.projectId)
      .execute();
    for (const part of chunks(ranked)) {
      await sql
        .prepare(
          'INSERT INTO scan_items (viewer, project_id, unit_id, item_key, item_rank, fragility, body) ' +
            `VALUES ${placeholders(part.length, 7)}`,
        )
        .bindParams(
          ...part.flatMap((s) => [
            k.viewer,
            k.projectId,
            s.id,
            s.key,
            s.rank,
            s.F,
            JSON.stringify(s),
          ]),
        )
        .execute();
    }
  }

  async latestViewerOf(projectId: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ viewer: string }>(
        'SELECT viewer FROM scan_reports WHERE project_id = ? AND sample = FALSE ' +
          'ORDER BY fetched_at DESC LIMIT 1',
      )
      .bindParams(projectId)
      .execute();
    return r.rows[0]?.viewer ?? null;
  }

  async projectsOf(viewer: string) {
    await ensureSchema();
    const r = await sql
      .prepare<{ project_id: string }>(
        'SELECT project_id FROM scan_reports WHERE viewer = ? AND sample = FALSE ORDER BY project_id',
      )
      .bindParams(viewer)
      .execute();
    return r.rows.map((x) => x.project_id);
  }

  async getReport(k: ScanKey) {
    await ensureSchema();
    const head = await sql
      .prepare<{ scan_id: string; sample: number | boolean; reused: number; body: string }>(
        'SELECT scan_id, sample, reused, body FROM scan_reports WHERE viewer = ? AND project_id = ?',
      )
      .bindParams(k.viewer, k.projectId)
      .execute();
    const row = head.rows[0];
    if (!row) return null;
    const items = await sql
      .prepare<{ body: string }>(
        'SELECT body FROM scan_items WHERE viewer = ? AND project_id = ? ORDER BY item_rank',
      )
      .bindParams(k.viewer, k.projectId)
      .execute();
    const { degradedRun, baseline, ...summary } = JSON.parse(row.body) as Summary & {
      degradedRun?: DegradedRun;
      baseline?: LoadPoint;
    };
    return {
      scanId: row.scan_id,
      sample: Boolean(Number(row.sample)),
      reused: Number(row.reused),
      ...(degradedRun && { degradedRun }),
      ...(baseline && { baseline }),
      report: {
        ...withKinds(summary as Summary),
        ranked: items.rows.map((x) => withDocs(JSON.parse(x.body) as ItemScore)),
      },
    };
  }

  async deleteScan(scanId: string) {
    await ensureSchema();
    await sql.prepare('DELETE FROM scan_rows WHERE scan_id = ?').bindParams(scanId).execute();
    await sql.prepare('DELETE FROM scan_discovery WHERE scan_id = ?').bindParams(scanId).execute();
  }
}
