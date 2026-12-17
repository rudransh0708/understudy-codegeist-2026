// Rovo action inputs come from the agent and may be wrong: pure checks, tested without Forge.
// Also the pure parts of the answers.
import type { AbsenceView, PickView } from '../app/handover';
import type { Candidate } from '../engine/pick';
import { STALE_AFTER_DAYS } from '../app/contract';
export interface ActionPayload {
  issueKey?: unknown;
  backupAccountId?: unknown;
  absent?: unknown;
  /** get_backup_for_item: one person to evaluate ("Could Mei cover PAY-1?"). */
  backup?: unknown;
  /** simulate_absence: who is out (names, comma separated) and the window (YYYY-MM-DD). */
  people?: unknown;
  from?: unknown;
  to?: unknown;
  projectKey?: unknown;
  context?: { cloudId?: string; accountId?: unknown; jira?: { issueKey?: unknown } };
}
export interface ActionContext {
  installContext?: string;
  /** The user who invoked the function; external MCP calls carry the caller only here. */
  principal?: { accountId?: unknown };
}

/**
 * Who called: Rovo agent calls put the invoker in payload.context.accountId (S7); external MCP
 * clients send a payload context with only cloudId, moduleKey and the product (S9, 17 Dec), so
 * the function context's principal is the fallback. Both are the signed-in user, never the app.
 * https://developer.atlassian.com/platform/forge/function-reference/arguments/
 * https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/
 */
export function invokerOf(p: ActionPayload, c?: ActionContext): string {
  for (const id of [p.context?.accountId, c?.principal?.accountId])
    if (typeof id === 'string' && id) return id;
  throw new Error('No signed-in user in the action context');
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
export function sourceOf(
  view: Pick<PickView, 'sample' | 'scan'>,
  projectKey: string,
  now: Date = new Date(),
) {
  if (view.sample)
    return 'The bundled sample team: scan the project in Understudy to see your own data.';
  const { scan } = view;
  const share =
    scan.graphShare === null
      ? ''
      : `, ${Math.round(scan.graphShare * 100)}% from the Teamwork Graph`;
  const head = `Your Understudy scan of ${projectKey} scored ${scan.scoredOn} (${scan.sources}${share}, read as you).`;
  const degraded = scan.degraded
    ? ` ${scan.summary ?? 'Atlassian’s Teamwork Graph was temporarily unavailable during this scan.'} Some links may be missing, so work can look less fragile than it is.`
    : '';
  const note = scan.note ? ` ${scan.note}` : '';
  const later = scan.degradedRun
    ? ` A later scan on ${scan.degradedRun.finishedAt.slice(0, 10)} was incomplete because Atlassian’s Teamwork Graph was temporarily unavailable, so this is the last complete scan.`
    : '';
  const age = Math.floor((now.getTime() - Date.parse(`${scan.scoredOn}T00:00:00Z`)) / 86_400_000);
  const stale =
    age > STALE_AFTER_DAYS
      ? ` Stale: scored ${age} days ago; rescan in Understudy for current numbers.`
      : '';
  return head + degraded + note + later + stale;
}

const PROJECT_KEY = /^[A-Z][A-Z0-9_]+$/;

/** A project key input ("pay" → "PAY"), or undefined. */
export function projectKeyOf(p: ActionPayload): string | undefined {
  const k = typeof p.projectKey === 'string' ? p.projectKey.trim().toUpperCase() : undefined;
  if (k && PROJECT_KEY.test(k)) return k;
  const c = p.context?.jira?.issueKey;
  return typeof c === 'string' && ISSUE_KEY.test(c) ? c.split('-')[0] : undefined;
}

/** "Priya, Sam and Ali" → ['Priya', 'Sam', 'Ali'], case kept (names are resolved later). */
export const parsePeople = (v: unknown): string[] =>
  typeof v === 'string'
    ? v
        .split(/[,;]| and /)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A YYYY-MM-DD input, undefined when absent; anything else is an error the agent can fix. */
export function dayOf(v: unknown, name: string): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || !ISO_DAY.test(v.trim()) || Number.isNaN(Date.parse(v.trim())))
    throw new Error(`${name} must be a date as YYYY-MM-DD, for example 2026-12-15`);
  return v.trim();
}

/** The simulate_absence answer: work and backups, never a ranking of people. */
export function absenceAnswer(view: AbsenceView, projectKey: string) {
  return {
    headline: view.headline,
    ...(view.leftOut && { leftOut: view.leftOut }),
    out: view.out.map((p) => p.name),
    from: view.from,
    to: view.to,
    // Docs folded under their stalled item, as in the app.
    stalled: view.stalled
      .filter((s) => !s.foldedInto)
      .map((s) => ({
        item: s.key ? `${s.key} ${s.title}` : s.title,
        linkedDocs: view.stalled
          .filter((d) => d.foldedInto === s.id)
          .map(
            (d) =>
              `${d.title} (${d.label}, F ${d.F.toFixed(2)}, known only by ${d.knowers.join(' and ')})`,
          ),
        kind: s.kind,
        fragility: `${s.label} (F ${s.F.toFixed(2)})`,
        knownOnlyBy: s.knowers,
        dueInWindow: s.dueInWindow.map((d) => `${d.key ?? d.title} due ${d.due}`),
        goals: s.goals,
        backup: s.understudy
          ? {
              name: s.understudy.name,
              accountId: s.understudy.id,
              reason: s.understudy.reason,
              consent: s.understudy.consent ?? 'not asked',
              otherTeam: s.crossTeam,
            }
          : null,
        noSafeBackup: s.noSafeBackup,
      })),
    goalsAtRisk: view.goalsAtRisk.map((g) => `${g.name}: ${g.units.join(', ')}`),
    // The same sentences as the Understudy page's two cards and banner.
    ...(view.resilience && { teamResilience: view.resilience }),
    // D15: the page's coverage line: is the team getting ready before anyone is out?
    teamCoverage: view.coverage.sentence,
    source: sourceOf(view, projectKey),
  };
}

/** Graph closeness in words: a person is never shown as a number (principle 1). */
export const proximityOf = (closeness: number) =>
  closeness <= 0 ? 'none' : closeness < 0.2 ? 'low' : closeness < 0.6 ? 'some' : 'close';

/** One evaluated person for get_backup_for_item's `backup` input. */
export function evaluatedAnswer(c: Candidate) {
  return {
    name: c.name,
    accountId: c.id,
    proximity: proximityOf(c.closeness),
    newToWork: Boolean(c.newToWork),
    openItems: c.openUnknown ? 'unknown' : c.open,
    status: c.status,
    overCapacity: c.status === 'over capacity',
    consent: c.consent ?? 'not asked',
    reason: c.reason,
    learnByDoingPlan: c.plan,
  };
}
