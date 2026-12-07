import { describe, expect, it } from 'vitest';
import { CURATED_QUERIES, findCuratedQuery, type CuratedQuery } from '../src/adapters/twg/curated';
import {
  discover,
  initialInputs,
  inputAris,
  mergeRuns,
  toMarkdown,
  toPageAri,
} from '../src/spike/runner';
import type { CuratedRunResult } from '../src/adapters/twg/paging';

const result = (over: Partial<CuratedRunResult>): CuratedRunResult => ({
  query: 'q',
  rows: 0,
  nullNodes: 0,
  pages: 1,
  shortPagesWithMore: 0,
  ms: 10,
  truncated: false,
  typeCounts: {},
  idsByType: {},
  nodes: [],
  ...over,
});

describe('spike runner', () => {
  it('builds user and Jira space ARIs from the product context', () => {
    const inputs = initialInputs({ accountId: 'acc', cloudId: 'cloud', projectId: '10001' });
    expect(inputs.user).toBe('ari:cloud:identity::user/acc');
    expect(inputs.jiraSpace).toBe('ari:cloud:jira:cloud:project/10001');
  });

  it('turns a page URL or id into a page ARI', () => {
    const url = 'https://example.atlassian.net/wiki/spaces/X/pages/123/Title';
    expect(toPageAri(url, 'c')).toBe('ari:cloud:confluence:c:page/123');
    expect(toPageAri('123', 'c')).toBe('ari:cloud:confluence:c:page/123');
    expect(toPageAri('ari:cloud:confluence:c:page/9', 'c')).toBe('ari:cloud:confluence:c:page/9');
    expect(toPageAri('nonsense', 'c')).toBe('');
  });

  it('splits a multi-ARI input field', () => {
    const q = findCuratedQuery('jiraWorkItemGoals') as CuratedQuery;
    const inputs = { ...initialInputs({}), workItem: 'ari:a, ari:b ari:c' };
    expect(inputAris(q, inputs)).toEqual(['ari:a', 'ari:b', 'ari:c']);
  });

  it('fills empty inputs from discovered ids but never overwrites', () => {
    const inputs = { ...initialInputs({}), team: 'ari:team/keep' };
    const next = discover(
      inputs,
      result({ idsByType: { JiraWorkItem: ['ari:1', 'ari:2'], AtlassianTeam: ['ari:team/new'] } }),
    );
    expect(next.workItem).toBe('ari:1, ari:2');
    expect(next.team).toBe('ari:team/keep');
  });

  it('sums runs over several inputs and keeps per-input rows', () => {
    const merged = mergeRuns('jiraWorkItemGoals', [
      { ari: 'ari:1', result: result({ rows: 1, typeCounts: { AtlassianGoal: 1 } }) },
      { ari: 'ari:2', result: result({ rows: 0, error: 'x' }) },
    ]);
    expect(merged.rows).toBe(1);
    expect(merged.pages).toBe(2);
    expect(merged.perInput).toEqual([
      { ari: 'ari:1', rows: 1 },
      { ari: 'ari:2', rows: 0 },
    ]);
    expect(merged.error).toBe('x');
  });

  it('renders a markdown row per catalog entry', () => {
    const md = toMarkdown(CURATED_QUERIES, {
      atlassianUserInTeams: mergeRuns('atlassianUserInTeams', [
        { ari: 'u', result: result({ rows: 1, typeCounts: { AtlassianTeam: 1 } }) },
      ]),
    });
    expect(md.split('\n')).toHaveLength(CURATED_QUERIES.length + 2);
    expect(md).toContain('| atlassianUserInTeams | 1 | 1 | 0 | 0 | 10 | AtlassianTeam×1 |');
    expect(md).toContain('| confluencePageOwners | not run |');
  });
});
