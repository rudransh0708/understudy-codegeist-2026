import { describe, expect, it } from 'vitest';
import { adfToText, ariTail, candidatesFrom, type ItemComment } from '../src/spike/item';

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
      { accountId: 'a1', displayName: 'Maya', accountType: 'atlassian' },
      { accountId: 'a2', displayName: 'Lena', accountType: 'atlassian' },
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
      { accountId: 'bot', displayName: 'Automation', accountType: 'app' },
      undefined,
      [],
    );
    expect(c).toEqual([]);
  });

  it('never returns a score, only reasons', () => {
    const [first] = candidatesFrom({ accountId: 'a1', displayName: 'Maya' }, undefined, []);
    expect(Object.keys(first ?? {}).sort()).toEqual(['accountId', 'name', 'reasons', 'sources']);
  });
});
