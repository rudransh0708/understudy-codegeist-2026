// S2: can an async event consumer still call the Teamwork Graph as the user who pushed it?
// Async events API: https://developer.atlassian.com/platform/forge/runtime-reference/async-events-api/
import { Queue, type AsyncEvent } from '@forge/events';
import { kvs } from '@forge/kvs';
import { probeGraphAsUser, probeRestAsApp } from './probes';
import { cloudIdFromInstallContext, spikeKey } from './spike-keys';

export const SPIKE_QUEUE = 'spike-async';
const queue = new Queue<{ pushedAt: string; pushedBy: string | null }>({ key: SPIKE_QUEUE });

export async function pushSpikeEvent(accountId: string | undefined) {
  const pushedAt = new Date().toISOString();
  const { jobId } = await queue.push({ body: { pushedAt, pushedBy: accountId ?? null } });
  await kvs.set(spikeKey('async', 'pushed'), { jobId, pushedAt });
  return { jobId, pushedAt };
}

interface ConsumerContext {
  installContext?: string;
  principal?: { accountId?: string };
}

export async function consumer(
  event: AsyncEvent<{ pushedAt: string; pushedBy: string | null }>,
  context: ConsumerContext,
) {
  const startedAt = new Date().toISOString();
  const cloudId = cloudIdFromInstallContext(context.installContext);
  const asUserGraph = await probeGraphAsUser(cloudId);
  const asAppRest = await probeRestAsApp();
  await kvs.set(spikeKey('async', 'result'), {
    jobId: event.jobId,
    pushedAt: event.body.pushedAt,
    startedAt,
    queueDelayMs: Date.parse(startedAt) - Date.parse(event.body.pushedAt),
    principalPresent: Boolean(context.principal?.accountId),
    principalIsPusher:
      Boolean(context.principal?.accountId) && context.principal?.accountId === event.body.pushedBy,
    asUserGraph,
    asAppRest,
  });
}
