// Idempotency for the one approval-gated write (create_handover_plan). Pure and unit-tested; the
// same key becomes the PRIMARY KEY of the plans table (D5). A duplicate insert means "already done".
import { ISSUE_KEY } from './item';

/** Jira Cloud account ids: legacy 24-hex, or `<digits>:<uuid>`. */
const ACCOUNT_ID = /^([0-9a-f]{24}|\d+:[0-9a-f-]{36})$/i;

export const isIssueKey = (s: unknown): s is string => typeof s === 'string' && ISSUE_KEY.test(s);
export const isAccountId = (s: unknown): s is string => typeof s === 'string' && ACCOUNT_ID.test(s);

/** UTC calendar date, so the key is the same all day wherever the lead is. */
export const utcDate = (d: Date) => d.toISOString().slice(0, 10);

/** `PAY-1|<accountId>|2026-12-04`. Throws on input the agent may have hallucinated. */
export function planKey(issueKey: unknown, backupAccountId: unknown, on: Date): string {
  if (!isIssueKey(issueKey)) throw new Error(`invalid issue key: ${String(issueKey)}`);
  if (!isAccountId(backupAccountId)) throw new Error('invalid backup account id');
  return `${issueKey}|${backupAccountId}|${utcDate(on)}`;
}

/** Last 6 characters, enough to compare identities in evidence without storing full ids. */
export const idTail = (id: string | undefined | null) => (id ? `…${id.slice(-6)}` : null);

/**
 * Outcome of the idempotent write, decided by whether the row exists, never by error text.
 * Observed (S8 retest): a duplicate insert fails with SQL_EXECUTION_ERROR and the message
 * "Unknown SQL execution error", and @forge/sql has no duplicate-key code. So the action reads the
 * row first and inserts only if it is absent. An insert error counts as "already done" only if
 * the row exists afterwards (a concurrent insert won); otherwise it is a real failure.
 */
export function planStatus(
  rowBefore: boolean,
  insert?: { ok: boolean; rowAfter?: boolean },
): 'already done' | 'created' | 'error' {
  if (rowBefore) return 'already done';
  if (!insert) return 'error';
  if (insert.ok) return 'created';
  return insert.rowAfter ? 'already done' : 'error';
}

/** Error text safe for evidence: account ids and the plan key are replaced. */
export function redact(text: string, ...secrets: (string | undefined)[]): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join('<redacted>');
  return out
    .replace(/\d+:[0-9a-f-]{36}/gi, '<accountId>')
    .replace(/\b[0-9a-f]{24}\b/gi, '<accountId>')
    .slice(0, 300);
}

/**
 * Which account an action runs for. Observed (S7): the function's second argument has no
 * `accountId` (keys installContext, installation, principal, workspaceId); the account id is in
 * `payload.context.accountId`, and `principal` may carry it too.
 */
export function invokerAccountId(
  payloadContext: { accountId?: unknown } | undefined,
  context: { accountId?: unknown; principal?: unknown } | undefined,
): { accountId?: string; from: string } {
  if (typeof payloadContext?.accountId === 'string')
    return { accountId: payloadContext.accountId, from: 'payload.context.accountId' };
  const p = context?.principal as { accountId?: unknown } | string | undefined;
  if (typeof p === 'string') return { accountId: p, from: 'context.principal' };
  if (typeof p?.accountId === 'string')
    return { accountId: p.accountId, from: 'context.principal.accountId' };
  if (typeof context?.accountId === 'string')
    return { accountId: context.accountId, from: 'context.accountId' };
  return { from: 'none' };
}
