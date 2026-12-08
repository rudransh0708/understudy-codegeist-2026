// The Rovo actions (also the rovo:mcp tool): the real PICK from the invoker's cached scan, a live
// Teamwork Graph read as the invoker (the S7 retest), and the one write through the same
// HandoverService as the app's "Create handover plan" button (D8, D10).
// Action payload/context: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/
// S7: the invoker is payload.context.accountId, not the function context's accountId.
import { kvs } from '@forge/kvs';
import { issueBasics } from '../adapters/forge';
import { Meter } from '../adapters/meter';
import { fetchAll } from '../adapters/twg/connection';
import { ari, QUERIES } from '../adapters/twg/queries';
import { twgRequest } from '../adapters/twg/request';
import { handover } from '../app/resolver';
import type { Candidate } from '../engine/pick';
import {
  isAbsent,
  issueKeyOf,
  parseAbsent,
  sourceOf,
  type ActionContext,
  type ActionPayload,
} from './inputs';

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function invoker(p: ActionPayload): string {
  const id = p.context?.accountId;
  if (typeof id !== 'string' || !id) throw new Error('No signed-in user in the action context');
  return id;
}

const cloudIdOf = (p: ActionPayload, c: ActionContext) =>
  p.context?.cloudId ?? /:site\/([0-9a-f-]+)$/i.exec(c.installContext ?? '')?.[1];

/** What the agent may show about a candidate: no scores, no raw ranking of people. */
const describe = (c: Candidate) => ({
  name: c.name,
  accountId: c.id,
  reason: c.reason,
  openItems: c.open,
  status: c.status,
  consent: c.consent ?? 'not asked',
});

/**
 * S7 retest: one live curated query as the invoker. Evidence goes to KVS with the request ids
 * of any failure, never tokens or comment text.
 */
async function liveCheck(cloudId: string, issueId: string) {
  const failed: string[] = [];
  const started = Date.now();
  const r = await fetchAll(
    (d, v) => twgRequest(d, v, cloudId),
    QUERIES.workItemComments,
    ari.issue(cloudId, issueId),
    new Meter({ maxRequests: 3, maxMs: 8_000 }),
    failed,
  ).catch((err: unknown) => ({ ok: false as const, error: message(err) }));
  const out = {
    graph: r.ok ? 'ok' : 'failed',
    comments: r.ok ? r.nodes.length : null,
    error: r.ok ? null : r.error,
    requestIds: failed,
    ms: Date.now() - started,
  };
  await kvs
    .set(`rovo:s7:${new Date().toISOString().replace(/[^0-9]/g, '')}`, {
      at: new Date().toISOString(),
      ...out,
    })
    .catch(() => undefined);
  return out;
}

export async function getBackupForItem(payload: ActionPayload, context: ActionContext) {
  const issueKey = issueKeyOf(payload);
  if (!issueKey) return { error: 'Give a Jira work item key such as PAY-1.' };
  try {
    const viewer = invoker(payload);
    const issue = await issueBasics(issueKey);
    const service = handover();
    const unitId = await service.unitFor(viewer, issue.project, issueKey);
    const view = await service.view(viewer, issue.project, unitId);
    const absent = parseAbsent(payload.absent);
    const candidates = (view.pick?.candidates ?? []).filter((c) => !isAbsent(c.name, absent));
    const cloudId = cloudIdOf(payload, context);
    return {
      issueKey,
      item: view.item.title,
      ...(view.item.key !== issueKey && { partOf: `${view.item.key} ${view.item.title}` }),
      fragility: { F: view.item.F, K: view.item.K, knownBy: view.item.knowers },
      understudies: candidates
        .filter((c) => c.status === 'eligible')
        .slice(0, 3)
        .map(describe),
      notPicked: candidates.filter((c) => c.status !== 'eligible').map(describe),
      noSafeBackup:
        view.pick?.noSafeBackup ??
        (candidates.some((c) => c.status === 'eligible') || !view.pick
          ? null
          : 'Everyone suggested is absent or unavailable.'),
      learnByDoingPlan: view.pick?.plan ?? [],
      note: view.note,
      source: sourceOf(view, issue.project.key),
      liveCheck: cloudId ? await liveCheck(cloudId, issue.id) : { graph: 'no cloudId' },
    };
  } catch (err) {
    return { error: `Could not get backups for ${issueKey}: ${message(err)}` };
  }
}

export async function createHandoverPlan(payload: ActionPayload) {
  const issueKey = issueKeyOf(payload);
  if (!issueKey) return { status: 'error', error: 'Give a Jira work item key such as PAY-1.' };
  if (typeof payload.backupAccountId !== 'string' || !payload.backupAccountId)
    return { status: 'error', error: 'Give the backup’s accountId from get_backup_for_item.' };
  try {
    const viewer = invoker(payload);
    const issue = await issueBasics(issueKey);
    const service = handover();
    const unitId = await service.unitFor(viewer, issue.project, issueKey);
    const r = await service.createPlan(viewer, issue.project, unitId, payload.backupAccountId);
    if (r.status === 'error') return r;
    return {
      status: r.status,
      issueKey: r.plan.issueKey,
      backup: r.plan.backupName,
      steps: r.plan.steps,
      createdAt: r.plan.createdAt,
      // The plan's Jira item (child task, sub-task or comment), or why writing it failed.
      jira: r.jira
        ? r.jira.state === 'created'
          ? { state: 'created', kind: r.jira.kind, issueKey: r.jira.issueKey }
          : {
              state: 'failed',
              error: r.jira.error,
              retry: 'Run this action again: it never creates a second Jira item.',
            }
        : null,
      ...(r.status === 'already done' && { note: r.note }),
    };
  } catch (err) {
    return { status: 'error', error: message(err) };
  }
}
