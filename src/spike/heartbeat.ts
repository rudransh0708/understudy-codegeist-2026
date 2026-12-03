// S3: scheduled trigger heartbeat. Docs say scheduled triggers run without a user context
// (https://developer.atlassian.com/platform/forge/manifest-reference/modules/scheduled-trigger/);
// this records whether asUser() fails here as D1 assumes, and whether asApp() REST works.
import { kvs } from '@forge/kvs';
import { probeGraphAsUser, probeRestAsApp } from './probes';
import { cloudIdFromInstallContext, spikeKey } from './spike-keys';

interface Heartbeat {
  count: number;
  firedAt: string[];
  last?: unknown;
}

export async function handler(_event: unknown, context: { installContext?: string } = {}) {
  const key = spikeKey('heartbeat');
  const prev = (await kvs.get<Heartbeat>(key)) ?? { count: 0, firedAt: [] };
  const at = new Date().toISOString();
  const cloudId = cloudIdFromInstallContext(context.installContext);
  await kvs.set(key, {
    count: prev.count + 1,
    firedAt: [...prev.firedAt, at].slice(-10),
    last: { at, asUserGraph: await probeGraphAsUser(cloudId), asAppRest: await probeRestAsApp() },
  });
}
