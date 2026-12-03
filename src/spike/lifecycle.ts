// S6: what does a lifecycle event carry? Stores key names only (describeLifecycle), never values.
// Events: https://developer.atlassian.com/platform/forge/events-reference/life-cycle/
import { kvs } from '@forge/kvs';
import { describeLifecycle, spikeKey } from './spike-keys';

export async function handler(event: Record<string, unknown>, context: Record<string, unknown>) {
  const at = new Date().toISOString();
  await kvs.set(
    spikeKey('lifecycle', at.replace(/[^0-9]/g, '')),
    describeLifecycle(event, context, at),
  );
}
