// S7/S8/S9: the Rovo actions (also exposed through rovo:mcp). Each invocation records evidence
// under `spike:rovo:*`: which identity it ran as, whether asUser() graph and REST worked, and ms.
// Action payload/context: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/
import { kvs } from '@forge/kvs';
import { sql } from '@forge/sql';
import { candidatesFrom, type ItemComment } from './item';
import { fetchGraphComments, fetchIssue, myAccountId } from './item-fetch';
import { idTail, isIssueKey, planKey } from './handover';
import { runSpikeMigrations } from './migrations';
import { cloudIdFromInstallContext, elapsed, spikeKey } from './spike-keys';

interface ActionPayload {
  issueKey?: unknown;
  backupAccountId?: unknown;
  context?: { cloudId?: string; jira?: { issueKey?: unknown } } & Record<string, unknown>;
}
interface ActionContext {
  accountId?: string;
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

/** Who invoked us, without storing a full account id. */
async function identity(context: ActionContext) {
  const me = await myAccountId().catch(() => undefined);
  return {
    contextAccountId: idTail(context.accountId),
    asUserAccountId: idTail(me),
    sameUser: Boolean(me) && me === context.accountId,
  };
}

export async function getBackupForItem(payload: ActionPayload, context: ActionContext) {
  const start = Date.now();
  const at = new Date().toISOString();
  const issueKey = issueKeyFrom(payload);
  const evidence: Record<string, unknown> = {
    action: 'get_backup_for_item',
    at,
    issueKey: issueKey ?? null,
    payloadKeys: keysOf(payload),
    payloadContextKeys: keysOf(payload.context),
    contextKeys: keysOf(context),
  };
  try {
    if (!issueKey) return { error: 'Give a Jira issue key such as PAY-1.' };
    evidence.identity = await identity(context);
    const issue = await fetchIssue(issueKey);
    evidence.rest = { ok: true, ms: issue.ms };
    const cloudId = payload.context?.cloudId ?? cloudIdFromInstallContext(context.installContext);
    const graph = cloudId
      ? await fetchGraphComments(cloudId, issue.id)
      : { ok: false, ms: 0, comments: [], authorField: 'not tried', error: 'no cloudId' };
    evidence.graph = {
      ok: graph.ok,
      ms: graph.ms,
      rows: graph.comments.length,
      authorField: graph.authorField,
      ...(graph.error && { error: graph.error }),
    };
    // D3: commenters from the graph when it names authors, else from REST (counted).
    const graphHasAuthors = graph.ok && graph.comments.some((c) => c.author);
    const comments: ItemComment[] = graphHasAuthors ? graph.comments : issue.restComments;
    evidence.commentersSource = graphHasAuthors ? 'teamwork-graph' : 'rest';
    const candidates = candidatesFrom(issue.assignee, issue.reporter, comments);
    evidence.candidates = candidates.length;
    return {
      issueKey,
      summary: issue.summary,
      candidates,
      note:
        'Spike stub (Step 1C): everyone directly linked to the item, with reasons. Not yet the ' +
        'Understudy ranking.',
      dataPath: {
        teamworkGraph: graph.ok ? 'ok' : `failed: ${graph.error}`,
        commenters: evidence.commentersSource,
      },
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
  const evidence: Record<string, unknown> = {
    action: 'create_handover_plan',
    at: now.toISOString(),
    contextAccountId: idTail(context.accountId),
    backupAccountId: idTail(
      typeof payload.backupAccountId === 'string' ? payload.backupAccountId : null,
    ),
  };
  try {
    const id = planKey(issueKeyFrom(payload), payload.backupAccountId, now);
    evidence.issueKey = id.split('|')[0];
    const migration = Date.now();
    await runSpikeMigrations();
    evidence.migrationMs = elapsed(migration);
    try {
      await sql
        .prepare(
          'INSERT INTO spike_plans (id, issue_key, backup_account_id, requested_by, created_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)',
        )
        .bindParams(id, id.split('|')[0], payload.backupAccountId, context.accountId ?? 'unknown')
        .execute();
      evidence.status = 'created';
      return { status: 'created', planId: id };
    } catch (insertError) {
      // A duplicate key has no dedicated error code, so "already done" means the row is there.
      const existing = await sql
        .prepare<{ created_at: string }>('SELECT created_at FROM spike_plans WHERE id = ?')
        .bindParams(id)
        .execute();
      evidence.insertError = (insertError as { code?: string }).code ?? message(insertError);
      if (!existing.rows[0]) throw insertError;
      evidence.status = 'already done';
      return {
        status: 'already done',
        planId: id,
        createdAt: existing.rows[0].created_at,
        note: 'A plan for this item, backup and date already exists. Nothing new was written.',
      };
    }
  } catch (err) {
    evidence.status = 'error';
    evidence.error = message(err);
    return { status: 'error', error: message(err) };
  } finally {
    evidence.ms = elapsed(start);
    await kvs.set(spikeKey('rovo', `plan-${stamp()}`), evidence).catch(() => undefined);
  }
}

/** For the "Check spike plans" button. */
export async function listSpikePlans() {
  await runSpikeMigrations();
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
