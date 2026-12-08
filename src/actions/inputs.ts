// Rovo action inputs come from the agent and may be wrong: pure checks, tested without Forge.
// Also the pure parts of the answers.
import type { PickView } from '../app/handover';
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

/** Where the answer came from, in the scan's own numbers: never a fixed "from the graph". */
export function sourceOf(view: PickView, projectKey: string) {
  if (view.sample)
    return 'The bundled sample team: scan the project in Understudy to see your own data.';
  const { scan } = view;
  const share =
    scan.graphShare === null
      ? ''
      : `, ${Math.round(scan.graphShare * 100)}% from the Teamwork Graph`;
  const head = `Your Understudy scan of ${projectKey} scored ${scan.scoredOn} (${scan.sources}${share}, read as you).`;
  const degraded = scan.degraded
    ? ` Degraded scan: ${scan.why ?? 'the Teamwork Graph was unavailable'}, so fragility may be understated.`
    : '';
  const later = scan.degradedRun
    ? ` A later scan on ${scan.degradedRun.finishedAt.slice(0, 10)} was degraded (${scan.degradedRun.why ?? 'Teamwork Graph unavailable'}) and was not used.`
    : '';
  return head + degraded + later;
}
