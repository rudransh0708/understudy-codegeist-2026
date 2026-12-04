// The one migration runner for the spike's Forge SQL tables (the docs say to use a single runner).
// Idempotent DDL; PRIMARY KEY doubles as the idempotency key for spike_plans (D5).
// https://developer.atlassian.com/platform/forge/storage-reference/sql-api-schema/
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
