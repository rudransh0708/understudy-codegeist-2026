// The one migration runner for the spike's Forge SQL tables (the docs say to use a single runner).
// Idempotent DDL; PRIMARY KEY doubles as the idempotency key for spike_plans (D5).
// https://developer.atlassian.com/platform/forge/storage-reference/sql-api-schema/
import { kvs } from '@forge/kvs';
import { migrationRunner } from '@forge/sql';

const runner = migrationRunner
  .enqueue(
    'v001_create_spike_scan',
    `CREATE TABLE IF NOT EXISTS spike_scan (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMP NOT NULL,
  bytes INT NOT NULL,
  body MEDIUMTEXT NOT NULL
)`,
  )
  .enqueue(
    'v002_create_spike_plans',
    `CREATE TABLE IF NOT EXISTS spike_plans (
  id VARCHAR(255) PRIMARY KEY,
  issue_key VARCHAR(32) NOT NULL,
  backup_account_id VARCHAR(128) NOT NULL,
  requested_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMP NOT NULL
)`,
  );

export const runSpikeMigrations = () => runner.run();

/** Bump when a migration is added, so `ensureSpikeSchema` runs the runner again. */
export const SPIKE_SCHEMA_VERSION = 'v002';
const SCHEMA_KEY = 'spike:sql:schema';
let ensured: Promise<void> | undefined;

/**
 * Runs the migrations once per schema version, not on every action call (S8: 1,079 ms cold,
 * 246 ms warm). The lifecycle trigger calls it on install and upgrade (the D7 setup path); this
 * lazy check (memory, then one KVS read) is the fallback if that event was missed.
 */
export function ensureSpikeSchema(force = false): Promise<void> {
  if (!ensured || force)
    ensured = (async () => {
      if (!force && (await kvs.get<string>(SCHEMA_KEY)) === SPIKE_SCHEMA_VERSION) return;
      await runSpikeMigrations();
      await kvs.set(SCHEMA_KEY, SPIKE_SCHEMA_VERSION);
    })().catch((err: unknown) => {
      ensured = undefined;
      throw err;
    });
  return ensured;
}
