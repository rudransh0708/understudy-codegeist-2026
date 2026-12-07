// Rovo action inputs come from the agent and may be wrong: pure checks, tested without Forge.
export interface ActionPayload {
  issueKey?: unknown;
  backupAccountId?: unknown;
  absent?: unknown;
  context?: { cloudId?: string; accountId?: unknown; jira?: { issueKey?: unknown } };
}
export interface ActionContext {
  installContext?: string;
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

/** Inputs come from the agent and may be wrong; prefer a valid input, else the page context. */
export function issueKeyOf(p: ActionPayload): string | undefined {
  const k = typeof p.issueKey === 'string' ? p.issueKey.trim().toUpperCase() : undefined;
  if (k && ISSUE_KEY.test(k)) return k;
  const c = p.context?.jira?.issueKey;
  return typeof c === 'string' && ISSUE_KEY.test(c) ? c : undefined;
}

/** "Priya, Sam and Ali" → ['priya', 'sam', 'ali']. */
export const parseAbsent = (v: unknown): string[] =>
  typeof v === 'string'
    ? v
        .split(/[,;]| and /)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : [];

/** A candidate is out if the agent named them by first name or full name. */
export const isAbsent = (name: string, absent: readonly string[]) =>
  absent.some((a) => name.toLowerCase() === a || name.toLowerCase().startsWith(`${a} `));
