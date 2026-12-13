// The Rovo actions (also the rovo:mcp tool): the real PICK from the invoker's cached scan, a live
// Teamwork Graph read as the invoker (the S7 retest), and the one write through the same
// HandoverService as the app's "Create handover plan" button (D8, D10).
// Action payload/context: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/
// S7: the invoker is payload.context.accountId, not the function context's accountId.
import { kvs } from '@forge/kvs';
import { issueBasics, projectBasics } from '../adapters/forge';
import { Meter } from '../adapters/meter';
import { fetchAll } from '../adapters/twg/connection';
import { ari, QUERIES } from '../adapters/twg/queries';
import { twgRequest } from '../adapters/twg/request';
import { resolvePeople } from '../app/handover';
import { plainError } from '../app/errors';
import { newcomerOnly } from '../app/newcomer';
import { handover } from '../app/resolver';
import type { Candidate } from '../engine/pick';
import {
  absenceAnswer,
  evaluatedAnswer,
  dayOf,
  isAbsent,
  issueKeyOf,
  parseAbsent,
  parsePeople,
  projectKeyOf,
  sourceOf,
  type ActionContext,
  type ActionPayload,
} from './inputs';

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** Where the sample lives: no real project has this id (src/app/sample.ts SAMPLE_KEY). */
const SAMPLE_PROJECT = { id: 'northwind-payments', key: 'SAMPLE' };

/** What an agent may repeat to a person: a plain summary, with details for support. */
const plain = (err: unknown) => {
  const p = plainError(err);
  return p.details ? { error: p.summary, details: p.details } : { error: p.summary };
};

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
  openItems: c.openUnknown ? 'unknown' : c.open,
  status: c.status,
  newToWork: Boolean(c.newToWork),
  consent: c.consent ?? 'not asked',
});

export const HEALTH_KEY = 'health:graph';

/**
 * Internal health check (from the S7 spike): one live curated query as the invoker. Evidence goes to KVS with the request ids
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
  // One record, the last check, for support: never a growing log.
  await kvs.set(HEALTH_KEY, { at: new Date().toISOString(), ...out }).catch(() => undefined);
  return out;
}

/** One named person as a backup for the unit: never a number for a person, only words. */
async function evaluateNamed(
  service: ReturnType<typeof handover>,
  viewer: string,
  project: { id: string; key: string },
  unitId: string,
  name: string,
  view: { item: { knowers: string[] } },
) {
  const q = name.trim();
  if (
    view.item.knowers.some((k) => k.toLowerCase().split(' ')[0] === q.toLowerCase().split(' ')[0])
  )
    return {
      name: q,
      isKnower: true,
      note: `${q} already knows this work: they are who needs a backup.`,
    };
  try {
    const options = await service.backupOptions(viewer, project, unitId);
    const [id] = resolvePeople([q], options);
    return evaluatedAnswer(await service.evaluate(viewer, project, unitId, id as string));
  } catch (err) {
    return { name: q, ...plain(err) };
  }
}

export async function getBackupForItem(payload: ActionPayload, context: ActionContext) {
  const issueKey = issueKeyOf(payload);
  if (!issueKey) return { error: 'Give a Jira work item key such as PAY-1.' };
  try {
    const viewer = invoker(payload);
    const issue = await issueBasics(issueKey);
    const service = handover();
    // Nobody has scanned this project yet: answer from the sample, and say so (Part C).
    const sampleUnit = await service.sampleUnitIfUnscanned(viewer, issue.project);
    const unitId = sampleUnit ?? (await service.unitFor(viewer, issue.project, issueKey));
    const view = await service.view(viewer, issue.project, unitId);
    const absent = parseAbsent(payload.absent);
    const candidates = (view.pick?.candidates ?? []).filter((c) => !isAbsent(c.name, absent));
    const cloudId = cloudIdOf(payload, context);
    return {
      issueKey,
      ...(sampleUnit && {
        sample: `Nobody has scanned ${issue.project.key} yet, so this answer is from Understudy’s sample team (Northwind Payments), not ${issueKey}. Open the Understudy page in ${issue.project.key} and scan to get answers about your own work.`,
      }),
      item: view.item.title,
      ...(view.item.key !== issueKey && { partOf: `${view.item.key} ${view.item.title}` }),
      fragility: { F: view.item.F, K: view.item.K, knownBy: view.item.knowers },
      understudies: candidates
        .filter((c) => c.status === 'eligible')
        .slice(0, 3)
        .map(describe),
      notPicked: candidates.filter((c) => c.status !== 'eligible').map(describe),
      // Same line as the app: every suggested backup is new to this work.
      newcomerOnly: newcomerOnly(candidates),
      noSafeBackup:
        view.pick?.noSafeBackup ??
        (candidates.some((c) => c.status === 'eligible') || !view.pick
          ? null
          : 'Everyone suggested is absent or unavailable.'),
      learnByDoingPlan: view.pick?.plan ?? [],
      // "Could Mei cover PAY-1?": that one person, evaluated honestly by the same rules.
      ...(typeof payload.backup === 'string' &&
        payload.backup.trim() && {
          evaluated: await evaluateNamed(
            service,
            viewer,
            issue.project,
            unitId,
            payload.backup,
            view,
          ),
        }),
      note: view.note,
      ...(view.leftOut && { leftOut: view.leftOut }),
      source: sourceOf(view, issue.project.key),
      liveCheck: cloudId ? await liveCheck(cloudId, issue.id) : { graph: 'no cloudId' },
    };
  } catch (err) {
    return { issueKey, ...plain(err) };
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
    return { status: 'error', ...plain(err) };
  }
}

/**
 * simulate_absence (GET): what stalls if these people are out in this window, on the same
 * engine and last good scan as the app's absence simulator. The project is the one named, the
 * one in context, or the invoker's only scanned project.
 */
export async function simulateAbsence(payload: ActionPayload, context: ActionContext) {
  try {
    const viewer = invoker(payload);
    const from = dayOf(payload.from, 'from');
    const to = dayOf(payload.to, 'to');
    const service = handover();
    const key = projectKeyOf(payload);
    let project: { id: string; key: string };
    if (key) project = await projectBasics(key);
    else {
      const scanned = await service.scannedProjects(viewer);
      if (scanned.length > 1)
        return {
          error: 'You have scanned more than one project: give projectKey, for example PAY.',
        };
      // No scan anywhere yet: the sample's absence, labelled as such (Part C).
      project = scanned[0] ? await projectBasics(scanned[0]) : SAMPLE_PROJECT;
    }
    const view = await service.simulate(viewer, project, {
      people: parsePeople(payload.people),
      from,
      to,
    });
    // The S7 live read, on the first stalled Jira item: proves the graph answers as the invoker.
    const first = view.sample ? undefined : view.stalled.find((s) => s.key)?.key;
    const cloudId = cloudIdOf(payload, context);
    return {
      ...absenceAnswer(view, project.key),
      liveCheck:
        cloudId && first
          ? await liveCheck(cloudId, (await issueBasics(first)).id)
          : {
              graph: view.sample
                ? 'sample team: no live read'
                : cloudId
                  ? 'nothing stalls: no item to read'
                  : 'no cloudId',
            },
    };
  } catch (err) {
    return plain(err);
  }
}
