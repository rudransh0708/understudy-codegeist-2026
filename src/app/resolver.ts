// The Understudy page's backend. Every call is a user invocation, so graph calls run as the
// viewer (D1); results are cached per viewer and project.
// Resolver context (accountId, cloudId, extension.project): https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/
// Project page extension data: https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-project-page/
import { ownArtifacts } from './own-artifacts';
import { kvs } from '@forge/kvs';
import { makeResolver } from '@forge/resolver';
import { kvGoalCache } from '../adapters/twg/goal-cache';
import { randomUUID } from 'node:crypto';
import {
  forgeJira,
  forgeVisibility,
  issueBasics,
  liveSource,
  pageBody,
  pageCommentTexts,
} from '../adapters/forge';
import type { ConsentState } from '../engine/pick';
import { forgeBriefModel } from '../llm/forge-model';
import { SqlBriefStore, SqlConsentStore, SqlPlanStore } from '../storage/handover-store';
import { ForgeScanStore } from '../storage/scan-store';
import type { AbsenceRequest, Defs } from './contract';
import { HandoverService } from './handover';
import { Service, type KeyValue, type Project } from './service';

interface Ctx {
  accountId?: string;
  cloudId?: string;
  extension?: {
    project?: { id?: string; key?: string };
    /** jira:issueContext. https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-context/ */
    issue?: { key?: string };
    /** confluence:contentBylineItem. https://developer.atlassian.com/platform/forge/manifest-reference/modules/confluence-content-byline-item/ */
    content?: { id?: string };
  };
}

function who(context: Ctx): { viewer: string; project: Project; cloudId: string } {
  const { accountId, cloudId, extension } = context;
  const project = extension?.project;
  if (!accountId) throw new Error('Understudy needs a signed-in user');
  if (!cloudId || !project?.id || !project.key)
    throw new Error('Open Understudy from a Jira space (project page)');
  return { viewer: accountId, project: { id: project.id, key: project.key }, cloudId };
}

const consents = new SqlConsentStore();
const plans = new SqlPlanStore();
const kv: KeyValue = { get: (k) => kvs.get(k), set: (k, v) => kvs.set(k, v as never) };

const service = (cloudId: string) =>
  new Service({
    store: new ForgeScanStore(),
    kv,
    visibility: forgeVisibility,
    source: (viewer) => liveSource(cloudId, kvGoalCache(kv, viewer, Date.now)),
    now: () => new Date(),
    newId: () => randomUUID(),
    consents: (projectId) => consents.forProject(projectId),
    ownArtifacts: async (projectId) =>
      ownArtifacts(await plans.forProject(projectId), forgeJira, projectId),
  });

/** PICK, consent, DRAFT and the one write; shared with the Rovo actions. */
export const handover = () =>
  new HandoverService({
    scans: new ForgeScanStore(),
    consents,
    plans,
    briefs: new SqlBriefStore(),
    model: () => forgeBriefModel(),
    description: async (key) => (await issueBasics(key)).description,
    page: pageBody,
    pageComments: pageCommentTexts,
    jira: forgeJira,
    now: () => new Date(),
    kv,
    visibility: forgeVisibility,
  });

/** Only the signed-in user; no project needed (requests can come from any project). */
function viewerOf(context: Ctx): string {
  if (!context.accountId) throw new Error('Understudy needs a signed-in user');
  return context.accountId;
}

const optionalDate = (v: unknown, name: string): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v))
    throw new Error(`${name} must be YYYY-MM-DD`);
  return v;
};

const people = (v: unknown): string[] => {
  if (v === undefined || v === null) return [];
  if (
    !Array.isArray(v) ||
    v.length > 10 ||
    !v.every((x) => typeof x === 'string' && x.length <= 255)
  )
    throw new Error('people must be up to 10 ids or names');
  return v as string[];
};

/** The manual-pick flag from the UI: only a boolean passes through. */
const manualOf = (v: unknown): { acceptOverCapacity?: boolean } | undefined =>
  v && typeof v === 'object'
    ? { acceptOverCapacity: (v as { acceptOverCapacity?: unknown }).acceptOverCapacity === true }
    : undefined;

const absenceOf = (a: {
  people?: unknown;
  from?: unknown;
  to?: unknown;
  sample?: unknown;
}): AbsenceRequest => ({
  ...(a.sample === true && { sample: true }),
  people: people(a.people),
  from: optionalDate(a.from, 'from'),
  to: optionalDate(a.to, 'to'),
});

const str = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !v || v.length > 255) throw new Error(`${name} is required`);
  return v;
};

export const handler = makeResolver<Defs>({
  getResults: ({ payload, context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).results(c.viewer, c.project, { sample: payload?.sample === true });
  },
  startScan: ({ payload, context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).start(c.viewer, c.project, false, payload?.lastTry === true);
  },
  rescan: ({ payload, context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).start(c.viewer, c.project, true, payload?.lastTry === true);
  },
  scanBatch: ({ context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).batch(c.viewer, c.project);
  },
  saveSettings: ({ payload, context }) => {
    const c = who(context as Ctx);
    return service(c.cloudId).saveSettings(c.project.id, Number(payload.overloadCap));
  },
  getItem: ({ payload, context }) => {
    const c = who(context as Ctx);
    return handover().view(c.viewer, c.project, str(payload.unitId, 'unitId'));
  },
  askBackup: ({ payload, context }) => {
    const c = who(context as Ctx);
    const a = payload.absence;
    return handover().ask(
      c.viewer,
      c.project,
      str(payload.unitId, 'unitId'),
      str(payload.personId, 'personId'),
      a ? absenceOf(a) : undefined,
      manualOf(payload.manual),
    );
  },
  backupOptions: ({ payload, context }) => {
    const c = who(context as Ctx);
    const a = payload.absence;
    return handover().backupOptions(
      c.viewer,
      c.project,
      str(payload.unitId, 'unitId'),
      a ? absenceOf(a) : undefined,
    );
  },
  evaluateBackup: ({ payload, context }) => {
    const c = who(context as Ctx);
    const a = payload.absence;
    return handover().evaluate(
      c.viewer,
      c.project,
      str(payload.unitId, 'unitId'),
      str(payload.personId, 'personId'),
      a ? absenceOf(a) : undefined,
    );
  },
  myRequests: ({ context }) => handover().mine(viewerOf(context as Ctx)),
  // The answer is always the invoking user's own: their accountId comes from the context.
  answerRequest: ({ payload, context }) =>
    handover().answer(
      viewerOf(context as Ctx),
      str(payload.projectId, 'projectId'),
      str(payload.unitId, 'unitId'),
      str(payload.answer, 'answer') as ConsentState,
    ),
  generateBrief: ({ payload, context }) => {
    const c = who(context as Ctx);
    return handover().brief(c.viewer, c.project, str(payload.unitId, 'unitId'));
  },
  createPlan: ({ payload, context }) => {
    const c = who(context as Ctx);
    return handover().createPlan(
      c.viewer,
      c.project,
      str(payload.unitId, 'unitId'),
      str(payload.backupAccountId, 'backupAccountId'),
      { acceptOverCapacity: payload.acceptOverCapacity === true },
    );
  },
  retryJira: ({ payload, context }) => {
    const c = who(context as Ctx);
    return handover().retryJira(c.viewer, c.project, str(payload.planId, 'planId'));
  },
  simulateAbsence: ({ payload, context }) => {
    const c = who(context as Ctx);
    return handover().simulate(c.viewer, c.project, absenceOf(payload));
  },
  getCoverage: ({ payload, context }) => {
    const c = who(context as Ctx);
    return handover().coverage(c.viewer, c.project, { sample: payload?.sample === true });
  },
  listPlans: ({ context }) => {
    const c = who(context as Ctx);
    return handover().plans(c.viewer, c.project);
  },
  // The Jira issue panel: the issue comes from the module's context, never the payload.
  getIssueItem: ({ context }) => {
    const c = who(context as Ctx);
    const key = (context as Ctx).extension?.issue?.key;
    return handover().issueItem(c.viewer, c.project, str(key, 'issue key'));
  },
  // The Confluence byline popup: read-only, from the viewer's own scans.
  getPageBadge: ({ context }) =>
    handover().pageBadge(
      viewerOf(context as Ctx),
      str((context as Ctx).extension?.content?.id, 'page id'),
    ),
});
