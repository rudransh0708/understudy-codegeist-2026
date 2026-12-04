// S6: what does a lifecycle event carry? Stores key names only (describeLifecycle), never values.
// Events: https://developer.atlassian.com/platform/forge/events-reference/life-cycle/
// D7: install/upgrade is also where the SQL schema is brought up to date.
import { kvs } from '@forge/kvs';
import { ensureSpikeSchema } from './migrations';
import { describeLifecycle, elapsed, spikeKey } from './spike-keys';

export async function handler(event: Record<string, unknown>, context: Record<string, unknown>) {
  const at = new Date().toISOString();
  const record: Record<string, unknown> = { ...describeLifecycle(event, context, at) };
  const start = Date.now();
  try {
    await ensureSpikeSchema(true);
    record.schema = { ok: true, ms: elapsed(start) };
  } catch (err) {
    record.schema = { ok: false, ms: elapsed(start), error: String(err) };
  }
  await kvs.set(spikeKey('lifecycle', at.replace(/[^0-9]/g, '')), record);
}
