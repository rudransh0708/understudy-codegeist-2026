import { describe, expect, it } from 'vitest';
import { findCuratedQuery, type CuratedQuery } from '../src/adapters/twg/curated';
import {
  PAGE_SIZE,
  runCuratedQuery,
  type GraphQLResponse,
  type Transport,
} from '../src/adapters/twg/paging';

const assigned = findCuratedQuery('atlassianUserAssignedJiraWorkItems') as CuratedQuery;
const owners = findCuratedQuery('confluencePageOwners') as CuratedQuery;

function page(
  field: string,
  ids: (string | null)[],
  hasNextPage: boolean,
  endCursor: string | null,
): GraphQLResponse {
  return {
    data: {
      [field]: {
        edges: ids.map((id) => ({ node: id === null ? null : { __typename: 'JiraWorkItem', id } })),
        pageInfo: { hasNextPage, endCursor },
      },
    },
  };
}

/** Fake transport that replays responses in order and records the variables it was sent. */
function scripted(responses: GraphQLResponse[]) {
  const calls: Record<string, unknown>[] = [];
  const transport: Transport = async (_query, variables) => {
    calls.push(variables);
    const next = responses[calls.length - 1];
    if (!next) throw new Error('unexpected extra request');
    return next;
  };
  return { transport, calls };
}

const ids = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe('runCuratedQuery', () => {
  it('keeps paging after a short page that still has hasNextPage: true', async () => {
    const f = assigned.field;
    const { transport, calls } = scripted([
      page(f, ids(PAGE_SIZE, 'a'), true, 'c1'),
      page(f, ids(3, 'b'), true, 'c2'), // short page, but not the end
      page(f, ids(2, 'c'), false, null),
    ]);

    const r = await runCuratedQuery(transport, assigned, 'ari:user');

    expect(r.rows).toBe(PAGE_SIZE + 5);
    expect(r.pages).toBe(3);
    expect(r.shortPagesWithMore).toBe(1);
    expect(r.error).toBeUndefined();
    expect(calls.map((c) => c.after)).toEqual([undefined, 'c1', 'c2']);
    expect(calls.every((c) => c.first === PAGE_SIZE)).toBe(true);
    expect(r.idsByType.JiraWorkItem?.slice(0, 2)).toEqual(['a0', 'a1']);
    expect(r.idsByType.JiraWorkItem).toHaveLength(25);
  });

  it('counts null nodes separately instead of crashing', async () => {
    const { transport } = scripted([page(owners.field, ['u1', null, null], false, null)]);
    const r = await runCuratedQuery(transport, owners, 'ari:page');
    expect(r.rows).toBe(3);
    expect(r.nullNodes).toBe(2);
  });

  it('reports GraphQL errors', async () => {
    const { transport } = scripted([{ errors: [{ message: 'Validation failed' }] }]);
    const r = await runCuratedQuery(transport, assigned, 'ari:user');
    expect(r.error).toBe('Validation failed');
    expect(r.rows).toBe(0);
  });

  it('stops when the cursor does not advance', async () => {
    const f = assigned.field;
    const { transport } = scripted([page(f, ['a'], true, 'same'), page(f, ['b'], true, 'same')]);
    const r = await runCuratedQuery(transport, assigned, 'ari:user');
    expect(r.pages).toBe(2);
    expect(r.error).toMatch(/endCursor/);
  });

  it('marks the result truncated at maxPages', async () => {
    const f = assigned.field;
    const { transport } = scripted([page(f, ['a'], true, 'c1'), page(f, ['b'], true, 'c2')]);
    const r = await runCuratedQuery(transport, assigned, 'ari:user', { maxPages: 2 });
    expect(r.truncated).toBe(true);
    expect(r.pages).toBe(2);
  });

  it('turns a thrown transport error into a result error', async () => {
    const transport: Transport = async () => {
      throw new Error('boom');
    };
    const r = await runCuratedQuery(transport, assigned, 'ari:user');
    expect(r.error).toBe('Error: boom');
  });

  it('sends the since window only for queries that define one', async () => {
    const withSince = findCuratedQuery('jiraWorkItemComments_P3650D') as CuratedQuery;
    const { transport, calls } = scripted([page(withSince.field, [], false, null)]);
    await runCuratedQuery(transport, withSince, 'ari:issue');
    expect(calls[0]?.since).toBe('P3650D');

    const plain = scripted([page(assigned.field, [], false, null)]);
    await runCuratedQuery(plain.transport, assigned, 'ari:user');
    expect(plain.calls[0]).not.toHaveProperty('since');
  });

  it('reads node labels from their per-type aliases', async () => {
    const spaces = findCuratedQuery('spacesByAtlassianTeam') as CuratedQuery;
    const { transport } = scripted([
      {
        data: {
          [spaces.field]: {
            edges: [
              { node: { __typename: 'JiraSpace', id: 'j', label_JiraSpace: 'PAY' } },
              { node: { __typename: 'ConfluenceSpace', id: 'c', label_ConfluenceSpace: 'NWP' } },
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      },
    ]);
    const r = await runCuratedQuery(transport, spaces, 'ari:team');
    expect(r.nodes).toEqual([
      { type: 'JiraSpace', id: 'j', label: 'PAY' },
      { type: 'ConfluenceSpace', id: 'c', label: 'NWP' },
    ]);
  });
});
