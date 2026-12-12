// The replay's people mapping (seed/lib/replay-map.ts): the top 6 contributors become the 6
// seed accounts, one account each; everyone else's activity is dropped, never re-credited.
import { describe, expect, it } from 'vitest';
import { mapReplay, type Issue, type IssueComment } from '../seed/lib/replay-map';

const user = (login: string, type = 'User') => ({ login, type });
let t = 0;
const at = () =>
  `2026-11-${String(10 + Math.floor(t++ / 10)).padStart(2, '0')}T00:00:${String(t % 60).padStart(2, '0')}Z`;
const issue = (number: number, by: string, over: Partial<Issue> = {}): Issue => ({
  number,
  user: user(by),
  assignees: [],
  state: 'open',
  created_at: at(),
  labels: [],
  body: null,
  ...over,
});
const comment = (number: number, by: string): IssueComment => ({
  number,
  user: user(by),
  created_at: at(),
});

// u1..u6 are the most active (u1 most); u7 and u8 are outside the top 6.
const issues: Issue[] = [
  ...[1, 2, 3, 4, 5, 6].map((n) => issue(n, `u${n}`)),
  issue(7, 'u7'), // opened outside the top 6, then discussed by u1
  issue(8, 'u2', { assignees: [user('u8')] }), // assigned only outside the top 6
  issue(9, 'dependabot[bot]', { user: user('dependabot[bot]', 'Bot') }),
];
const comments: IssueComment[] = [
  // activity: u1 7, u2 5, u3 4, u4 3, u6 3, u5 2, u7 2 (u5 first: earlier), u8 0
  ...[1, 1, 1, 1, 1].map(() => comment(1, 'u1')),
  ...[2, 2, 2, 2].map(() => comment(2, 'u2')),
  ...[3, 3, 3].map(() => comment(3, 'u3')),
  ...[4, 4].map(() => comment(4, 'u4')),
  comment(5, 'u5'),
  ...[6, 6].map(() => comment(6, 'u6')),
  comment(7, 'u1'),
  comment(1, 'u7'),
];

describe('replay people mapping', () => {
  const m = mapReplay(issues, comments);
  const all = [...m.epics, ...m.items] as {
    creator: string;
    assignee: string | null;
    comments?: { author: string }[];
  }[];

  it('maps the top 6 to the 6 accounts, one each, by activity rank', () => {
    expect(m.ranked).toEqual(['u1', 'u2', 'u3', 'u4', 'u6', 'u5', 'u7']);
    const people = new Set(
      all.flatMap((w) => [w.creator, w.assignee, ...(w.comments ?? []).map((c) => c.author)]),
    );
    people.delete(null as never);
    expect([...people].sort()).toEqual(['ali', 'lena', 'mei', 'omar', 'priya', 'sam']);
  });

  it('drops an item opened outside the top 6, with its comments: never credited to a commenter', () => {
    expect(m.dropped.notTop6Items).toEqual([7]);
    expect(all).toHaveLength(7); // items 1–6 and 8; 7 and the bot's item are gone
    // u1 commented on #7: that comment went with the item (6 kept on #1, not 7 anywhere).
    expect(all.flatMap((w) => w.comments ?? []).filter((c) => c.author === 'priya')).toHaveLength(
      5,
    );
  });

  it('drops comments and assignments by people outside the top 6', () => {
    expect(m.dropped.notTop6Comments).toBe(1); // u7 on #1
    expect(m.dropped.assigneesOutside).toBe(1); // #8, assigned only to u8
    const eight = all[6];
    expect(eight).toMatchObject({ creator: 'sam', assignee: null });
    expect(m.dropped.bots).toBe(1);
  });
});
