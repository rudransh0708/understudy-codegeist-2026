// The Understudy page's backend. Every call is a user invocation, so graph calls run as the
// viewer (D1); results are cached per viewer and project.
// Resolver context (accountId, cloudId, extension.project): https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/
// Project page extension data: https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-project-page/
import { kvs } from '@forge/kvs';
import { makeResolver } from '@forge/resolver';
import { randomUUID } from 'node:crypto';
import { liveSource } from '../adapters/forge';
import { ForgeScanStore } from '../storage/scan-store';
import type { Defs } from './contract';
import { Service, type Project } from './service';

interface Ctx {
  accountId?: string;
  cloudId?: string;
  extension?: { project?: { id?: string; key?: string } };
}

function who(context: Ctx): { viewer: string; project: Project; cloudId: string } {
  const { accountId, cloudId, extension } = context;
  const project = extension?.project;
  if (!accountId) throw new Error('Understudy needs a signed-in user');
  if (!cloudId || !project?.id || !project.key)
    throw new Error('Open Understudy from a Jira space (project page)');
  return { viewer: accountId, project: { id: project.id, key: project.key }, cloudId };
}

const service = (cloudId: string) =>
  new Service({
    store: new ForgeScanStore(),
    kv: { get: (k) => kvs.get(k), set: (k, v) => kvs.set(k, v as never) },
    source: () => liveSource(cloudId),
    now: () => new Date(),
    newId: () => randomUUID(),
  });

export const handler = makeResolver<Defs>({
  getResults: ({ context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).results(c.viewer, c.project);
  },
  startScan: ({ context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).start(c.viewer, c.project, false);
  },
  rescan: ({ context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).start(c.viewer, c.project, true);
  },
  scanBatch: ({ context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).batch(c.viewer, c.project);
  },
  saveSettings: ({ payload, context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).saveSettings(c.project.id, Number(payload.overloadCap));
  },
});
