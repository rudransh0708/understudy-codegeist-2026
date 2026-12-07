import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { GraphSnapshot } from '../src/engine/graph';
import {
  checkToMarkdown,
  issueAri,
  pageAri,
  projectAri,
  runNorthwindCheck,
  type RunOne,
} from '../src/spike/northwind';
import { NORTHWIND_EXPECTED as EXP, NORTHWIND_SITE } from '../src/spike/northwind-expected';
import type { CuratedRunResult } from '../src/adapters/twg/paging';
import { buildExpected } from '../seed/lib/check';

const CLOUD = 'cloud-1';
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/northwind.graph.json', import.meta.url), 'utf8'),
) as GraphSnapshot;

const result = (nodes: { type: string; label: string }[]): CuratedRunResult => ({
  query: 'q',
  rows: nodes.length,
  nullNodes: 0,
  pages: 1,
  shortPagesWithMore: 0,
  ms: 1,
  truncated: false,
  typeCounts: {},
  idsByType: {},
  nodes: nodes.map((n) => ({ ...n, id: `${n.type}:${n.label}` })),
});

const userId = (name: string) => `AtlassianUser:${name}`;
const teamId = (name: string) => `AtlassianTeam:${name}`;

/** A fake graph that answers exactly like the ground truth, with optional overrides. */
function fakeGraph(override: Record<string, { type: string; label: string }[]> = {}): {
  run: RunOne;
  calls: string[];
} {
  const answers: Record<string, { type: string; label: string }[]> = {};
  const p = EXP.site.projects;
  for (const [key, id] of Object.entries(p)) {
    answers[`jiraSpaceWorkItems ${projectAri(CLOUD, id)}`] = (EXP.spaceWorkItems[key] ?? []).map(
      (label) => ({ type: 'JiraWorkItem', label }),
    );
    answers[`atlassianTeamsBySpace ${projectAri(CLOUD, id)}`] = EXP.teams
      .filter((t) => t.spaces.includes(key))
      .map((t) => ({ type: 'AtlassianTeam', label: t.name }));
  }
  for (const t of EXP.teams) {
    answers[`atlassianTeamMembers ${teamId(t.name)}`] = t.members.map((label) => ({
      type: 'AtlassianUser',
      label,
    }));
    answers[`spacesByAtlassianTeam ${teamId(t.name)}`] = t.spaces.map((label) => ({
      type: label === 'NWP' ? 'ConfluenceSpace' : 'JiraSpace',
      label,
    }));
  }
  for (const person of EXP.people)
    answers[`atlassianUserAssignedJiraWorkItems ${userId(person.name)}`] = person.assigned.map(
      (label) => ({ type: 'JiraWorkItem', label }),
    );
  answers[`jiraWorkItemComments_P3650D ${issueAri(CLOUD, EXP.comments.issueId)}`] = Array.from(
    { length: EXP.comments.count },
    (_, i) => ({ type: 'JiraWorkItemComment', label: `c${i}` }),
  );
  const page = pageAri(CLOUD, EXP.page.id);
  answers[`confluencePageCreator ${page}`] = EXP.page.creator.map(user);
  answers[`confluencePageContributors ${page}`] = EXP.page.contributors.map(user);
  answers[`confluencePageOwners ${page}`] = EXP.page.owners.map(user);
  for (const g of EXP.goals)
    answers[`jiraWorkItemGoals ${issueAri(CLOUD, g.issueId)}`] = g.goals.map((label) => ({
      type: 'AtlassianGoal',
      label,
    }));
  Object.assign(answers, override);
  const calls: string[] = [];
  return {
    calls,
    run: (key, ari) => {
      calls.push(`${key} ${ari}`);
      const nodes = answers[`${key} ${ari}`];
      return Promise.resolve(
        nodes ? result(nodes) : { ...result([]), error: `unexpected call ${key} ${ari}` },
      );
    },
  };
}

function user(label: string) {
  return { type: 'AtlassianUser', label };
}

const PAY = EXP.site.projects.PAY ?? '';

describe('Northwind check', () => {
  it('expected values match the fixture and the seed record (regenerate with check:build)', () => {
    expect(buildExpected(fixture, NORTHWIND_SITE)).toEqual(EXP);
  });

  it('expected values follow the scenarios: Lena is not a page contributor, two goal epics', () => {
    expect(EXP.page.contributors).toEqual(['Priya Raman']);
    expect(EXP.goals.map((g) => g.key)).toEqual(['PAY-1', 'PAY-5']);
    expect(EXP.spaceWorkItems.PAY).toHaveLength(40);
    expect(EXP.spaceWorkItems.NWPLAT).toHaveLength(12);
    expect(EXP.people.find((p) => p.key === 'lena')?.assigned).toEqual([]);
  });

  it('passes every row when the graph answers like the ground truth', async () => {
    const { run } = fakeGraph();
    const rows = await runNorthwindCheck(run, { cloudId: CLOUD, projectId: PAY }, EXP);
    // 1 space + 2×2 team rows + 6 users + 1 comments + 3 page + 2 goals
    expect(rows).toHaveLength(17);
    expect(rows.filter((r) => r.status !== 'PASS')).toEqual([]);
  });

  it('builds every input from context and the seed record, never from typed text', async () => {
    const { run, calls } = fakeGraph();
    await runNorthwindCheck(run, { cloudId: CLOUD, projectId: PAY }, EXP);
    expect(calls).toContain(`jiraWorkItemComments_P3650D ari:cloud:jira:${CLOUD}:issue/66403`);
    expect(calls).toContain(`confluencePageOwners ari:cloud:confluence:${CLOUD}:page/5505025`);
    expect(calls).toContain(`jiraSpaceWorkItems ari:cloud:jira:${CLOUD}:project/10203`);
  });

  it('fails a row on an extra team member (e.g. the admin) and names it', async () => {
    const team = EXP.teams[0];
    if (!team) throw new Error('no team');
    const { run } = fakeGraph({
      [`atlassianTeamMembers ${teamId(team.name)}`]: [...team.members, 'Site Admin'].map(user),
    });
    const rows = await runNorthwindCheck(run, { cloudId: CLOUD, projectId: PAY }, EXP);
    const row = rows.find((r) => r.check === `Members of ${team.name}`);
    expect(row?.status).toBe('FAIL');
    expect(row?.note).toContain('extra: Site Admin');
  });

  it('fails when a commenter shows up as a page contributor', async () => {
    const { run } = fakeGraph({
      [`confluencePageContributors ${pageAri(CLOUD, EXP.page.id)}`]: [
        user('Priya Raman'),
        user('Lena Novak'),
      ],
    });
    const rows = await runNorthwindCheck(run, { cloudId: CLOUD, projectId: PAY }, EXP);
    expect(rows.find((r) => r.query === 'confluencePageContributors')?.status).toBe('FAIL');
  });

  it('marks downstream rows FAIL (not PASS) when a team is not in the graph yet', async () => {
    const { run } = fakeGraph({
      [`atlassianTeamsBySpace ${projectAri(CLOUD, PAY)}`]: [],
    });
    const rows = await runNorthwindCheck(run, { cloudId: CLOUD, projectId: PAY }, EXP);
    expect(rows.find((r) => r.check === 'Assigned to Priya Raman')?.status).toBe('FAIL');
  });

  it('reports INFO outside the Northwind spaces', async () => {
    const { run } = fakeGraph({ [`jiraSpaceWorkItems ${projectAri(CLOUD, '999')}`]: [] });
    const rows = await runNorthwindCheck(run, { cloudId: CLOUD, projectId: '999' }, EXP);
    expect(rows[0]?.status).toBe('INFO');
  });

  it('checks the work items of every Northwind space on the global page (no project)', async () => {
    const { run } = fakeGraph();
    const rows = await runNorthwindCheck(run, { cloudId: CLOUD }, EXP);
    const spaces = rows.filter((r) => r.query === 'jiraSpaceWorkItems').map((r) => r.check);
    expect(spaces).toEqual(Object.keys(EXP.site.projects).map((k) => `Work items in ${k}`));
  });

  it('renders Markdown with the minutes since the seed and manual steps', async () => {
    const { run } = fakeGraph();
    const rows = await runNorthwindCheck(run, { cloudId: CLOUD, projectId: PAY }, EXP);
    const md = checkToMarkdown(rows, EXP, '2026-12-03T18:45:20Z', 'PAY');
    expect(md).toContain('**17 PASS, 0 FAIL**');
    expect(md).toContain('(2026-12-03T17:45:20Z): 60');
    expect(md).toContain('(2026-12-03T17:57:00Z): 48');
  });
});
