import { describe, expect, it } from 'vitest';
import {
  adfToText,
  ariTail,
  candidatesFrom,
  graphUser,
  workItemPeople,
  type ItemComment,
} from '../src/spike/item';

const adf = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Retry with ' },
        { type: 'text', text: 'backoff.' },
      ],
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cap at 5' }] }],
        },
      ],
    },
  ],
};

describe('adfToText', () => {
  it('flattens paragraphs and lists to plain text', () => {
    expect(adfToText(adf)).toContain('Retry with backoff.');
    expect(adfToText(adf)).toContain('cap at 5');
  });
  it('handles empty and string input', () => {
    expect(adfToText(null)).toBe('');
    expect(adfToText('plain')).toBe('plain');
  });
});

describe('ariTail', () => {
  it('takes the id after the last slash', () => {
    expect(ariTail('ari:cloud:jira:c:issue-comment/66403/10042')).toBe('10042');
    expect(ariTail('ari:cloud:identity::user/557058:abc')).toBe('557058:abc');
  });
});

describe('candidatesFrom', () => {
  const comment = (
    id: string,
    accountId: string,
    name: string,
    source: ItemComment['source'] = 'teamwork-graph',
  ): ItemComment => ({
    id,
    text: 'x',
    author: { accountId, name },
    source,
  });

  it('merges roles per person with reasons and sources, and counts comments', () => {
    const c = candidatesFrom(
      {
        assignee: { accountId: 'a1', displayName: 'Maya', accountType: 'atlassian' },
        reporter: { accountId: 'a2', displayName: 'Lena', accountType: 'atlassian' },
        source: 'rest',
      },
      [comment('1', 'a1', 'Maya'), comment('2', 'a1', 'Maya'), comment('3', 'a3', 'Omar')],
    );
    expect(c).toEqual([
      {
        accountId: 'a1',
        name: 'Maya',
        reasons: ['assignee', 'commented ×2'],
        sources: ['rest', 'teamwork-graph'],
      },
      { accountId: 'a2', name: 'Lena', reasons: ['reporter'], sources: ['rest'] },
      { accountId: 'a3', name: 'Omar', reasons: ['commented ×1'], sources: ['teamwork-graph'] },
    ]);
  });

  it('excludes bot and app accounts', () => {
    const c = candidatesFrom(
      {
        assignee: { accountId: 'bot', displayName: 'Automation', accountType: 'app' },
        source: 'rest',
      },
      [],
    );
    expect(c).toEqual([]);
  });

  it('never returns a score, only reasons', () => {
    const [first] = candidatesFrom(
      { assignee: { accountId: 'a1', displayName: 'Maya' }, source: 'teamwork-graph' },
      [],
    );
    expect(Object.keys(first ?? {}).sort()).toEqual(['accountId', 'name', 'reasons', 'sources']);
  });
});

describe('graph people', () => {
  const user = (id: string, name: string) => ({
    __typename: 'AtlassianUser',
    id: `ari:cloud:identity::user/${id}`,
    name,
  });
  it('maps a graph user ARI to an account id', () => {
    expect(graphUser(user('712020:abc', 'Lena'))).toEqual({
      accountId: '712020:abc',
      displayName: 'Lena',
    });
    expect(graphUser(null)).toBeUndefined();
    expect(graphUser({ __typename: 'Unknown' })).toBeUndefined();
  });
  it('finds the work item by key and reads assignee and reporter', () => {
    const edges = [
      { node: { key: 'PAY-2', assignee: user('x', 'Omar') } },
      { node: { key: 'PAY-1', assignee: user('a1', 'Priya'), reporter: user('a1', 'Priya') } },
      { node: null },
    ];
    expect(workItemPeople(edges, 'PAY-1')).toEqual({
      found: true,
      assignee: { accountId: 'a1', displayName: 'Priya' },
      reporter: { accountId: 'a1', displayName: 'Priya' },
    });
    expect(workItemPeople(edges, 'PAY-9')).toEqual({ found: false });
    expect(workItemPeople(undefined, 'PAY-1')).toEqual({ found: false });
  });
  it('records the graph as the source of assignee and reporter', () => {
    const [c] = candidatesFrom(
      { assignee: { accountId: 'a1', displayName: 'Priya' }, source: 'teamwork-graph' },
      [],
    );
    expect(c?.sources).toEqual(['teamwork-graph']);
  });
});
