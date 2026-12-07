// S1 "Timed scan": runs every curated query the engine needs for one team scope, as the user,
// with full paging, inside ONE resolver invocation. It measures whether a scan fits the 25 s
// resolver limit (https://developer.atlassian.com/platform/forge/limits-invocation/).
// Pure apart from the injected runner, so the plan and the bookkeeping are unit-tested.
import type { CuratedRunResult } from '../adapters/twg/paging';

export interface ScanScope {
  cloudId: string;
  /** Jira project ids of the spaces under analysis. */
  projectIds: string[];
  /** Confluence page ids. No curated query lists a space's pages, so they come from the seed record. */
  pageIds: string[];
  /** Team display names that define the scope (other teams on the same spaces are ignored). */
  teamNames: string[];
}

/** Runs one curated query for one input; `budgetMs` is the time it may still use. */
export type ScanRunner = (
  key: string,
  inputAri: string,
  budgetMs: number,
) => Promise<CuratedRunResult>;

export interface QueryStats {
  calls: number;
  requests: number;
  rows: number;
  totalMs: number;
  maxMs: number;
  errors: number;
}

export interface ScanStats {
  startedAt: string;
  totalMs: number;
  concurrency: number;
  requests: number;
  rows: number;
  tasks: number;
  /** Tasks never started because the time budget ran out. */
  skipped: number;
  completed: boolean;
  /** Counts of what the scan found, used to extrapolate to a bigger team. */
  found: { teams: number; users: number; workItems: number; pages: number; goals: number };
  perQuery: Record<string, QueryStats>;
  /** First few distinct errors, verbatim. */
  errors: string[];
}

export interface ScanOptions {
  concurrency?: number;
  /** Hard budget for the whole scan, kept well under the 25 s resolver limit. */
  budgetMs?: number;
  now?: () => number;
}

const jiraSpace = (c: string, id: string) => `ari:cloud:jira:${c}:project/${id}`;
const page = (c: string, id: string) => `ari:cloud:confluence:${c}:page/${id}`;

const idsOf = (r: CuratedRunResult, type: string) =>
  r.nodes.filter((n) => n.type === type).map((n) => n.id);

/** Runs `fn` over `items` with at most `limit` in flight. Results keep the input order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export async function timedScan(
  run: ScanRunner,
  scope: ScanScope,
  { concurrency = 8, budgetMs = 20_000, now = Date.now }: ScanOptions = {},
): Promise<ScanStats> {
  const t0 = now();
  const stats: ScanStats = {
    startedAt: new Date(t0).toISOString(),
    totalMs: 0,
    concurrency,
    requests: 0,
    rows: 0,
    tasks: 0,
    skipped: 0,
    completed: true,
    found: { teams: 0, users: 0, workItems: 0, pages: scope.pageIds.length, goals: 0 },
    perQuery: {},
    errors: [],
  };
  const { cloudId } = scope;

  /** One phase: every task in parallel (bounded); returns the results that ran. */
  const phase = async (tasks: { key: string; input: string }[]) => {
    stats.tasks += tasks.length;
    const results = await mapLimit(tasks, concurrency, async ({ key, input }) => {
      const left = budgetMs - (now() - t0);
      if (left <= 0) {
        stats.skipped += 1;
        stats.completed = false;
        return undefined;
      }
      const r = await run(key, input, left);
      const q = (stats.perQuery[key] ??= {
        calls: 0,
        requests: 0,
        rows: 0,
        totalMs: 0,
        maxMs: 0,
        errors: 0,
      });
      q.calls += 1;
      q.requests += r.pages;
      q.rows += r.rows;
      q.totalMs += r.ms;
      q.maxMs = Math.max(q.maxMs, r.ms);
      stats.requests += r.pages;
      stats.rows += r.rows;
      if (r.truncated) stats.completed = false;
      if (r.error) {
        q.errors += 1;
        if (stats.errors.length < 5 && !stats.errors.includes(r.error)) stats.errors.push(r.error);
      }
      return r;
    });
    return results.filter((r): r is CuratedRunResult => r !== undefined);
  };

  // 1. Teams on the spaces, filtered to the scope's teams.
  const teamRuns = await phase(
    scope.projectIds.map((id) => ({ key: 'atlassianTeamsBySpace', input: jiraSpace(cloudId, id) })),
  );
  const teamIds = [
    ...new Set(
      teamRuns.flatMap((r) =>
        r.nodes
          .filter((n) => n.type === 'AtlassianTeam' && scope.teamNames.includes(n.label))
          .map((n) => n.id),
      ),
    ),
  ];
  stats.found.teams = teamIds.length;

  // 2. Members and linked spaces of each team; work items of each Jira space.
  const second = await phase([
    ...teamIds.flatMap((id) => [
      { key: 'atlassianTeamMembers', input: id },
      { key: 'spacesByAtlassianTeam', input: id },
    ]),
    ...scope.projectIds.map((id) => ({ key: 'jiraSpaceWorkItems', input: jiraSpace(cloudId, id) })),
  ]);
  const users = [...new Set(second.flatMap((r) => idsOf(r, 'AtlassianUser')))];
  const workItems = [...new Set(second.flatMap((r) => idsOf(r, 'JiraWorkItem')))];
  // Confluence space ARIs come from the graph itself (spacesByAtlassianTeam), not built by hand.
  const confluenceSpaces = [...new Set(second.flatMap((r) => idsOf(r, 'ConfluenceSpace')))];
  stats.found.users = users.length;
  stats.found.workItems = workItems.length;

  // 3. Per user, per work item and per page: the knowledge signals.
  const third = await phase([
    ...confluenceSpaces.map((id) => ({ key: 'atlassianTeamsBySpace_confluence', input: id })),
    ...users.flatMap((u) => [
      { key: 'atlassianUserAssignedJiraWorkItems', input: u },
      { key: 'atlassianUserReportedJiraWorkItems', input: u },
    ]),
    ...workItems.flatMap((w) => [
      { key: 'jiraWorkItemComments_P3650D', input: w },
      { key: 'jiraWorkItemGoals', input: w },
    ]),
    ...scope.pageIds.flatMap((p) =>
      ['confluencePageCreator', 'confluencePageContributors', 'confluencePageOwners'].map(
        (key) => ({ key, input: page(cloudId, p) }),
      ),
    ),
  ]);
  const goals = [...new Set(third.flatMap((r) => idsOf(r, 'AtlassianGoal')))];
  stats.found.goals = goals.length;

  // 4. Goal updates: context for the handover (DRAFT), never a knowledge signal (R8).
  await phase(goals.map((g) => ({ key: 'atlassianGoalUpdates', input: g })));

  stats.totalMs = now() - t0;
  return stats;
}

/**
 * Requests a scan of a team this size needs, from the plan above: 1 team lookup per Jira space
 * plus 1 per Confluence space, 2 per team, 1 per Jira space (+1 per 25 work items of paging),
 * 2 per user (+~1 per 25 items of paging), 2 per work item, 3 per page, 1 per goal.
 */
export function estimateRequests(size: {
  teams: number;
  spaces: number;
  users: number;
  workItems: number;
  pages: number;
  goals: number;
}): number {
  return (
    size.spaces +
    1 +
    2 * size.teams +
    size.spaces +
    Math.ceil(size.workItems / 25) +
    2 * size.users +
    Math.ceil(size.workItems / 25) +
    2 * size.workItems +
    3 * size.pages +
    size.goals
  );
}
