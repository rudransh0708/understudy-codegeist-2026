// The app's one migration runner for Forge SQL (the docs say to use a single runner), for the
// spike tables and the product tables. Idempotent DDL. Run once per schema version (D5).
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
  )
  // Phase 1 of a scan (teams, people, items, pages, phase-1 edges).
  .enqueue(
    'v003_create_scan_discovery',
    `CREATE TABLE IF NOT EXISTS scan_discovery (
  scan_id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMP NOT NULL,
  body MEDIUMTEXT NOT NULL
)`,
  )
  // Phase 2: one row per scanned work item or page, so a rescan can reuse unchanged rows.
  .enqueue(
    'v004_create_scan_rows',
    `CREATE TABLE IF NOT EXISTS scan_rows (
  scan_id VARCHAR(64) NOT NULL,
  target_id VARCHAR(128) NOT NULL,
  body MEDIUMTEXT NOT NULL,
  PRIMARY KEY (scan_id, target_id)
)`,
  )
  // The latest finished report per viewer and project (D1: cached per viewer).
  .enqueue(
    'v005_create_scan_reports',
    `CREATE TABLE IF NOT EXISTS scan_reports (
  viewer VARCHAR(128) NOT NULL,
  project_id VARCHAR(64) NOT NULL,
  scan_id VARCHAR(64) NOT NULL,
  fetched_at VARCHAR(32) NOT NULL,
  sample BOOLEAN NOT NULL,
  reused INT NOT NULL,
  body MEDIUMTEXT NOT NULL,
  PRIMARY KEY (viewer, project_id)
)`,
  )
  // One row per ranked item of that report (D5), for lookups by item.
  .enqueue(
    'v006_create_scan_items',
    `CREATE TABLE IF NOT EXISTS scan_items (
  viewer VARCHAR(128) NOT NULL,
  project_id VARCHAR(64) NOT NULL,
  unit_id VARCHAR(128) NOT NULL,
  item_key VARCHAR(64),
  item_rank INT NOT NULL,
  fragility DOUBLE NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (viewer, project_id, unit_id)
)`,
  );

export const runMigrations = () => runner.run();

/** Bump when a migration is added, so `ensureSchema` runs the runner again. */
export const SCHEMA_VERSION = 'v006';
const SCHEMA_KEY = 'sql:schema';
let ensured: Promise<void> | undefined;

/**
 * Runs the migrations once per schema version, not on every call (S8: 1,079 ms cold, 246 ms
 * warm). The lifecycle trigger runs it on install and upgrade (D7); this lazy check (memory, then
 * one KVS read) is the fallback for minor deploys, which fire no upgrade event.
 */
export function ensureSchema(force = false): Promise<void> {
  if (!ensured || force)
    ensured = (async () => {
      if (!force && (await kvs.get<string>(SCHEMA_KEY)) === SCHEMA_VERSION) return;
      await runMigrations();
      await kvs.set(SCHEMA_KEY, SCHEMA_VERSION);
    })().catch((err: unknown) => {
      ensured = undefined;
      throw err;
    });
  return ensured;
}
