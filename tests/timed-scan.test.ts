import { describe, expect, it } from 'vitest';
import { estimateRequests, mapLimit, timedScan, type ScanRunner } from '../src/spike/timed-scan';
import type { CuratedRunResult } from '../src/adapters/twg/paging';

const result = (
  query: string,
  nodes: { type: string; id: string; label: string }[],
  extra: Partial<CuratedRunResult> = {},
): CuratedRunResult => ({
  query,
  rows: nodes.length,
  nullNodes: 0,
  pages: 1,
  shortPagesWithMore: 0,
  ms: 5,
  truncated: false,
  typeCounts: {},
  idsByType: {},
  nodes,
  ...extra,
});

const u = (n: number) => ({ type: 'AtlassianUser', id: `user/${n}`, label: `User ${n}` });

/** A small graph: one scoped team, one foreign team, 2 users, 2 work items, 1 goal. */
const graph: ScanRunner = async (key, input) => {
  switch (key) {
    case 'atlassianTeamsBySpace':
      return result(key, [
        { type: 'AtlassianTeam', id: 'team/1', label: 'Northwind Payments' },
        { type: 'AtlassianTeam', id: 'team/bot', label: 'Bot Team 7' },
      ]);
    case 'atlassianTeamMembers':
      return result(key, [u(1), u(2)]);
    case 'spacesByAtlassianTeam':
      return result(key, [{ type: 'ConfluenceSpace', id: 'space/9', label: 'NWP' }]);
    case 'jiraSpaceWorkItems':
      return result(key, [
        { type: 'JiraWorkItem', id: 'issue/1', label: 'PAY-1' },
        { type: 'JiraWorkItem', id: 'issue/2', label: 'PAY-2' },
      ]);
    case 'jiraWorkItemGoals':
      return result(
        key,
        input === 'issue/1' ? [{ type: 'AtlassianGoal', id: 'goal/1', label: 'G' }] : [],
      );
    default:
      return result(key, []);
  }
};

const scope = {
  cloudId: 'c',
  projectIds: ['10203'],
  pageIds: ['p1'],
  teamNames: ['Northwind Payments'],
};

describe('mapLimit', () => {
  it('keeps order and never exceeds the limit', async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      return n * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50, 60, 70]);
    expect(peak).toBe(3);
  });
});

describe('timedScan', () => {
  it('plans every query from what the graph returns, and counts requests', async () => {
    const calls: string[] = [];
    const stats = await timedScan(async (k, i, b) => {
      calls.push(`${k} ${i}`);
      return graph(k, i, b);
    }, scope);
    expect(stats.found).toEqual({ teams: 1, users: 2, workItems: 2, pages: 1, goals: 1 });
    // Only the scoped team is expanded, never the foreign one.
    expect(calls.some((c) => c.includes('team/bot'))).toBe(false);
    expect(calls).toContain('atlassianTeamsBySpace_confluence space/9');
    expect(calls).toContain('jiraSpaceWorkItems ari:cloud:jira:c:project/10203');
    expect(calls).toContain('confluencePageOwners ari:cloud:confluence:c:page/p1');
    expect(calls).toContain('atlassianGoalUpdates goal/1');
    // 1 + (2 + 1) + (1 + 4 + 4 + 3) + 1
    expect(stats.tasks).toBe(17);
    expect(stats.requests).toBe(17);
    expect(stats.perQuery.atlassianUserAssignedJiraWorkItems?.calls).toBe(2);
    expect(stats.completed).toBe(true);
    expect(stats.skipped).toBe(0);
  });

  it('stops starting tasks when the budget is spent and says so', async () => {
    let t = 0;
    const stats = await timedScan(
      async (k, i, b) => {
        t += 600; // each call "takes" 600 ms of the 1 s budget
        return graph(k, i, b);
      },
      scope,
      { budgetMs: 1000, concurrency: 1, now: () => t },
    );
    expect(stats.completed).toBe(false);
    expect(stats.skipped).toBeGreaterThan(0);
    expect(stats.tasks).toBeGreaterThan(stats.tasks - stats.skipped);
  });

  it('records truncation and the first distinct errors', async () => {
    const stats = await timedScan(
      async (k, i, b) =>
        k === 'jiraWorkItemComments_P3650D'
          ? result(k, [], { error: 'HTTP 429', truncated: true })
          : graph(k, i, b),
      scope,
    );
    expect(stats.completed).toBe(false);
    expect(stats.errors).toEqual(['HTTP 429']);
    expect(stats.perQuery.jiraWorkItemComments_P3650D?.errors).toBe(2);
  });
});

describe('estimateRequests', () => {
  it('matches the plan for the Northwind-sized fixture above', () => {
    // 1 Jira space + 1 Confluence space, 1 team, 2 users, 2 items, 1 page, 1 goal = 17 tasks,
    // plus one paging request per 25 items on two lists.
    expect(
      estimateRequests({ teams: 1, spaces: 1, users: 2, workItems: 2, pages: 1, goals: 1 }),
    ).toBe(17 + 2);
  });
  it('grows linearly: a 10× team is ~10× the requests', () => {
    const small = estimateRequests({
      teams: 2,
      spaces: 2,
      users: 6,
      workItems: 52,
      pages: 8,
      goals: 3,
    });
    const big = estimateRequests({
      teams: 20,
      spaces: 20,
      users: 60,
      workItems: 520,
      pages: 80,
      goals: 30,
    });
    expect(big / small).toBeGreaterThan(9);
    expect(big / small).toBeLessThan(11);
  });
});
