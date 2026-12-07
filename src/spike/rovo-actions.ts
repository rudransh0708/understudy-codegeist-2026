// S7/S8/S9: the Rovo actions (also exposed through rovo:mcp). Each invocation records evidence
// under `spike:rovo:*`: which identity it ran as, every graph request with its error, which
// source each signal came from (D3), and ms.
// Action payload/context: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/
import { kvs } from '@forge/kvs';
import { sql } from '@forge/sql';
import { candidatesFrom, type GraphAttempt, type ItemComment, type People } from './item';
import { fetchGraphComments, fetchGraphPeople, fetchIssue, myAccountId } from './item-fetch';
import { idTail, invokerAccountId, isIssueKey, planStatus, planKey, redact } from './handover';
import { ensureSpikeSchema } from './migrations';
import { cloudIdFromInstallContext, elapsed, spikeKey } from './spike-keys';
import { runtimeContextAri } from '../adapters/twg/request';

interface ActionPayload {
  issueKey?: unknown;
  backupAccountId?: unknown;
  context?: { cloudId?: string; accountId?: unknown; jira?: { issueKey?: unknown } } & Record<
    string,
    unknown
  >;
}
interface ActionContext {
  accountId?: unknown;
  principal?: unknown;
  installContext?: string;
}

const message = (err: unknown) =>
  err instanceof Error ? `${err.name}: ${err.message}` : String(err);
const stamp = () => new Date().toISOString().replace(/[^0-9]/g, '');
const keysOf = (v: unknown) => (v && typeof v === 'object' ? Object.keys(v).sort() : []);

/** Inputs come from the LLM and may be wrong; prefer a valid input, else the page context. */
function issueKeyFrom(payload: ActionPayload): string | undefined {
  if (isIssueKey(payload.issueKey)) return payload.issueKey;
  const fromContext = payload.context?.jira?.issueKey;
  return isIssueKey(fromContext) ? fromContext : undefined;
}

/** Who invoked us vs who asUser() runs as, without storing a full account id. */
async function identity(payload: ActionPayload, context: ActionContext) {
  const invoker = invokerAccountId(payload.context, context);
  const me = await myAccountId().catch(() => undefined);
  return {
    invokerAccountId: idTail(invoker.accountId),
    invokerFrom: invoker.from,
    principalType: context.principal === undefined ? 'absent' : typeof context.principal,
    asUserAccountId: idTail(me),
    sameUser: Boolean(me) && me === invoker.accountId,
  };
}

export async function getBackupForItem(payload: ActionPayload, context: ActionContext) {
  const start = Date.now();
  const issueKey = issueKeyFrom(payload);
  const graph: GraphAttempt[] = [];
  const fallbacks: string[] = [];
  const evidence: Record<string, unknown> = {
    action: 'get_backup_for_item',
    at: new Date().toISOString(),
    issueKey: issueKey ?? null,
    payloadKeys: keysOf(payload),
    payloadContextKeys: keysOf(payload.context),
    contextKeys: keysOf(context),
    runtimeContextAri: runtimeContextAri(),
    graph,
    fallbacks,
  };
  try {
    if (!issueKey) return { error: 'Give a Jira issue key such as PAY-1.' };
    evidence.identity = await identity(payload, context);
    const issue = await fetchIssue(issueKey);
    evidence.rest = { ok: true, ms: issue.ms, use: 'key → issue/project ids, summary' };
    const cloudId = payload.context?.cloudId ?? cloudIdFromInstallContext(context.installContext);
    if (!cloudId) throw new Error('no cloudId in payload or context');

    const gComments = await fetchGraphComments(cloudId, issue.id, graph);
    const gPeople = issue.projectId
      ? await fetchGraphPeople(cloudId, issue.projectId, issueKey, graph)
      : { ok: false, fallbackReason: 'REST returned no project id' };

    // D3: graph first; each REST fallback is recorded with its reason.
    const people: People = gPeople.ok
      ? { assignee: gPeople.assignee, reporter: gPeople.reporter, source: 'teamwork-graph' }
      : { assignee: issue.assignee, reporter: issue.reporter, source: 'rest' };
    if (!gPeople.ok) fallbacks.push(`people → REST: ${gPeople.fallbackReason}`);
    let comments: ItemComment[] = issue.restComments;
    if (gComments.ok && gComments.withAuthors) comments = gComments.comments;
    else
      fallbacks.push(
        `commenters → REST: ${gComments.fallbackReason ?? 'graph comments carry no author'}`,
      );
    evidence.sources = { people: people.source, commenters: comments[0]?.source ?? 'none' };

    const candidates = candidatesFrom(people, comments);
    evidence.candidates = candidates.length;
    return {
      issueKey,
      summary: issue.summary,
      candidates,
      note:
        'Spike stub (Step 1C): everyone directly linked to the item, with reasons. Not yet the ' +
        'Understudy ranking.',
      dataPath: { ...(evidence.sources as object), fallbacks },
    };
  } catch (err) {
    evidence.error = message(err);
    return { error: `Could not read ${issueKey}: ${message(err)}` };
  } finally {
    evidence.ms = elapsed(start);
    await kvs.set(spikeKey('rovo', `get-${stamp()}`), evidence).catch(() => undefined);
  }
}

export async function createHandoverPlan(payload: ActionPayload, context: ActionContext) {
  const start = Date.now();
  const now = new Date();
  const invoker = invokerAccountId(payload.context, context);
  const backup = typeof payload.backupAccountId === 'string' ? payload.backupAccountId : undefined;
  const evidence: Record<string, unknown> = {
    action: 'create_handover_plan',
    at: now.toISOString(),
    invokerAccountId: idTail(invoker.accountId),
    invokerFrom: invoker.from,
    backupAccountId: idTail(backup),
  };
  try {
    const id = planKey(issueKeyFrom(payload), payload.backupAccountId, now);
    const issueKey = id.split('|')[0] as string;
    evidence.issueKey = issueKey;
    const schema = Date.now();
    await ensureSpikeSchema();
    evidence.schemaMs = elapsed(schema);
    const findPlan = async () =>
      (
        await sql
          .prepare<{ created_at: string }>('SELECT created_at FROM spike_plans WHERE id = ?')
          .bindParams(id)
          .execute()
      ).rows[0];
    const before = await findPlan();
    if (before) {
      evidence.status = planStatus(true);
      evidence.insertAttempted = false;
      return {
        status: 'already done',
        planId: id,
        createdAt: before.created_at,
        note: 'A plan for this item, backup and date already exists. Nothing new was written.',
      };
    }
    evidence.insertAttempted = true;
    try {
      await sql
        .prepare(
          'INSERT INTO spike_plans (id, issue_key, backup_account_id, requested_by, created_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)',
        )
        .bindParams(id, issueKey, backup, invoker.accountId ?? 'unknown')
        .execute();
      evidence.status = planStatus(false, { ok: true });
      return { status: 'created', planId: id };
    } catch (insertError) {
      const e = insertError as { code?: string; message?: string; context?: unknown };
      evidence.insertError = {
        code: e.code ?? null,
        message: redact(e.message ?? message(insertError), id, backup),
        contextKeys: keysOf(e.context),
      };
      const after = await findPlan();
      evidence.status = planStatus(false, { ok: false, rowAfter: Boolean(after) });
      if (!after) throw insertError;
      return {
        status: 'already done',
        planId: id,
        createdAt: after.created_at,
        note: 'Another request created this plan at the same moment. Nothing new was written.',
      };
    }
  } catch (err) {
    evidence.status = 'error';
    evidence.error = redact(message(err), backup);
    return { status: 'error', error: redact(message(err), backup) };
  } finally {
    evidence.ms = elapsed(start);
    await kvs.set(spikeKey('rovo', `plan-${stamp()}`), evidence).catch(() => undefined);
  }
}

/** For the "Check spike plans" button. */
export async function listSpikePlans() {
  await ensureSpikeSchema();
  const r = await sql
    .prepare<{ id: string; issue_key: string; created_at: string }>(
      'SELECT id, issue_key, created_at FROM spike_plans ORDER BY created_at DESC LIMIT 20',
    )
    .execute();
  // The key holds a full account id; show only its tail.
  return r.rows.map((row) => {
    const [issue, account, date] = row.id.split('|');
    return {
      id: `${issue}|${idTail(account)}|${date}`,
      issueKey: row.issue_key,
      createdAt: row.created_at,
    };
  });
}
