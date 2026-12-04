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
