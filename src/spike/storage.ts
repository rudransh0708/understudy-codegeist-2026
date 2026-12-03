// S4: the same cached scan written to and read back from KVS and Forge SQL, with timings.
// KVS limits: https://developer.atlassian.com/platform/forge/limits-kvs-ce/
// SQL limits: https://developer.atlassian.com/platform/forge/limits-sql/
// SQL API:    https://developer.atlassian.com/platform/forge/storage-reference/sql-api/
import { kvs, WhereConditions } from '@forge/kvs';
import { migrationRunner, sql } from '@forge/sql';
import { NORTHWIND_EXPECTED } from './northwind-expected';
import { elapsed, spikeKey, SPIKE_PREFIX } from './spike-keys';

// Idempotent DDL, as the schema docs recommend. Production runs migrations from a consumer.
const CREATE_SPIKE_SCAN = `CREATE TABLE IF NOT EXISTS spike_scan (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMP NOT NULL,
  bytes INT NOT NULL,
  body MEDIUMTEXT NOT NULL
)`;
const migrations = migrationRunner.enqueue('v001_create_spike_scan', CREATE_SPIKE_SCAN);

const message = (err: unknown) =>
  err instanceof Error ? `${err.name}: ${err.message}` : String(err);

/** A cached Northwind scan, repeated `times` to simulate a bigger team. */
function payload(times: number) {
  return JSON.stringify({
    kind: 'spike-cached-scan',
    at: new Date().toISOString(),
    copies: Array.from({ length: times }, () => NORTHWIND_EXPECTED),
  });
}

async function timed<T>(fn: () => Promise<T>) {
  const start = Date.now();
  try {
    const value = await fn();
    return { ok: true, ms: elapsed(start), value };
  } catch (err) {
    return { ok: false, ms: elapsed(start), error: message(err) };
  }
}

export async function storageTest() {
  const sizes = [1, 10, 40].map((times) => ({ times, body: payload(times) }));
  const out: Record<string, unknown> = {
    bytes: Object.fromEntries(sizes.map((s) => [`x${s.times}`, s.body.length])),
  };

  out.migration = await timed(() => migrations.run());

  for (const { times, body } of sizes) {
    const key = spikeKey('scan', `northwind-x${times}`);
    const write = await timed(() => kvs.set(key, body));
    const read = await timed(async () => ((await kvs.get<string>(key)) ?? '').length);
    out[`kvs_x${times}`] = { write, read };

    const id = `northwind-x${times}`;
    const sqlWrite = await timed(() =>
      sql
        .prepare(
          'REPLACE INTO spike_scan (id, created_at, bytes, body) VALUES (?, CURRENT_TIMESTAMP, ?, ?)',
        )
        .bindParams(id, body.length, body)
        .execute(),
    );
    const sqlRead = await timed(async () => {
      const r = await sql
        .prepare<{ bytes: number }>('SELECT bytes FROM spike_scan WHERE id = ?')
        .bindParams(id)
        .execute();
      return r.rows[0]?.bytes ?? null;
    });
    out[`sql_x${times}`] = { write: sqlWrite, read: sqlRead };
  }

  // Query ability: KVS can only list by key prefix; SQL can filter and aggregate.
  out.kvsPrefixQuery = await timed(async () => {
    const r = await kvs
      .query()
      .where('key', WhereConditions.beginsWith(SPIKE_PREFIX))
      .limit(50)
      .getMany();
    return r.results.map((x) => x.key);
  });
  out.sqlAggregate = await timed(async () => {
    const r = await sql
      .prepare<{ n: number; total: number }>(
        'SELECT COUNT(*) AS n, SUM(bytes) AS total FROM spike_scan WHERE bytes > ?',
      )
      .bindParams(0)
      .execute();
    return r.rows[0] ?? null;
  });
  return out;
}

/** Everything the spike stored under `spike:` (for the "Check async/heartbeat/lifecycle" buttons). */
export async function readSpikeKeys(prefix: string) {
  const r = await kvs
    .query()
    .where('key', WhereConditions.beginsWith(spikeKey(prefix)))
    .limit(50)
    .getMany();
  // Cached scans are large; show their size, not their content.
  return r.results.map((x) => ({
    key: x.key,
    value:
      typeof x.value === 'string' && x.value.length > 2000 ? `<${x.value.length} chars>` : x.value,
  }));
}
