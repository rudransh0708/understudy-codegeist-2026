// The replay's people mapping (seed/build-replay.ts), pure so it can be tested. Contributors
// become the 6 seed accounts by activity rank (rank 1 → env 1), one account each. Everyone else's
// activity is DROPPED, never re-credited: an item opened by someone outside the top 6 is left out
// with its comments, their comments elsewhere are left out, and an assignee outside the top 6
// leaves the item unassigned. (Before 12 Dec such an item was credited to its first top-6
// commenter, which turned a comment into a "created" edge: docs/fresh-site.md, Layer 3.)

export interface User {
  login: string;
  type: string;
}
export interface Issue {
  number: number;
  user: User;
  assignees: User[];
  state: 'open' | 'closed';
  created_at: string;
  labels: { name: string }[];
  body: string | null;
  pull_request?: { merged_at: string | null };
}
export interface IssueComment {
  number: number;
  user: User;
  created_at: string;
}

export const KEYS = ['priya', 'sam', 'ali', 'mei', 'omar', 'lena'] as const;

const isBot = (u: User) => u.type === 'Bot' || u.login.endsWith('[bot]');

export interface ReplayMap {
  epics: Record<string, unknown>[];
  items: Record<string, unknown>[];
  /** Logins by activity rank (items opened + comments written). */
  ranked: string[];
  activity: Map<string, number>;
  humans: Issue[];
  commentsRead: number;
  commentsKept: number;
  dropped: {
    bots: number;
    /** Items opened by someone outside the top 6 (with their comments). */
    notTop6Items: number[];
    /** Comments by people outside the top 6, on items that were kept. */
    notTop6Comments: number;
    /** Kept items whose GitHub assignees were all outside the top 6. */
    assigneesOutside: number;
  };
}

/** Issues and comments must already be in the window, sorted by creation. */
export function mapReplay(issues: Issue[], allComments: IssueComment[]): ReplayMap {
  const comments = allComments.filter((c) => !isBot(c.user));
  const humans = issues.filter((i) => !isBot(i.user));

  // Activity rank: items opened + comments written, ties by first appearance (stable).
  const activity = new Map<string, number>();
  const first = new Map<string, number>();
  const seen = (login: string) => {
    activity.set(login, (activity.get(login) ?? 0) + 1);
    if (!first.has(login)) first.set(login, first.size);
  };
  humans.forEach((i) => seen(i.user.login));
  comments.forEach((c) => seen(c.user.login));
  const ranked = [...activity.keys()].sort(
    (a, b) =>
      (activity.get(b) ?? 0) - (activity.get(a) ?? 0) || (first.get(a) ?? 0) - (first.get(b) ?? 0),
  );
  const keyOf = new Map(ranked.slice(0, 6).map((login, i) => [login, KEYS[i] as string]));
  const key = (u: User | undefined) => (u ? keyOf.get(u.login) : undefined);

  // "fixes #12": which pull request fixed which issue (only numbers are read from the body).
  const FIX = /\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\s+#(\d+)/gi;
  const fixedBy = new Map<number, Issue>();
  for (const pr of humans.filter((i) => i.pull_request && key(i.user)))
    for (const m of (pr.body ?? '').matchAll(FIX)) {
      const n = Number(m[1]);
      const target = humans.find((i) => i.number === n && !i.pull_request && key(i.user));
      if (target && !fixedBy.has(n)) fixedBy.set(n, pr);
    }
  const fixes = new Set([...fixedBy.values()].map((pr) => pr.number));

  const commentsOn = (n: number) =>
    comments
      .filter((c) => c.number === n && key(c.user))
      .map((c, i) => ({ author: key(c.user) as string, text: `Comment ${i + 1}.` }));

  let n = 0;
  const label = () => String(++n).padStart(2, '0');
  const epics: Record<string, unknown>[] = [];
  const items: Record<string, unknown>[] = [];
  const dropped: ReplayMap['dropped'] = {
    bots: issues.length - humans.length,
    notTop6Items: [],
    notTop6Comments: 0,
    assigneesOutside: 0,
  };
  const kept: number[] = [];
  for (const i of humans) {
    if (fixes.has(i.number)) continue; // replayed as the child of the issue it fixed
    const creator = key(i.user);
    if (!creator) {
      dropped.notTop6Items.push(i.number);
      continue;
    }
    kept.push(i.number);
    const status = i.state === 'closed' ? 'done' : 'todo';
    const pr = fixedBy.get(i.number);
    const assigned = i.assignees.map(key).find(Boolean);
    if (i.assignees.length && !assigned) dropped.assigneesOutside++;
    const id = `rw-${label()}`;
    if (pr) {
      kept.push(pr.number);
      const fixer = key(pr.user) as string;
      epics.push({
        id,
        space: 'RW',
        title: `Work item ${id.slice(3)}`,
        creator,
        assignee: assigned ?? fixer,
        status,
        description: 'Replayed structure only (Layer 3); no original text.',
        comments: commentsOn(i.number),
      });
      items.push({
        id: `${id}-fix`,
        epic: id,
        title: `Change for work item ${id.slice(3)}`,
        creator: fixer,
        assignee: fixer,
        status: pr.state === 'closed' ? 'done' : 'todo',
        comments: commentsOn(pr.number),
      });
    } else {
      items.push({
        id,
        space: 'RW',
        title: `${i.pull_request ? 'Change' : 'Work item'} ${id.slice(3)}`,
        creator,
        assignee: assigned ?? (i.pull_request ? creator : null),
        status,
        comments: commentsOn(i.number),
      });
    }
  }
  for (const w of [...epics, ...items] as { comments?: unknown[] }[])
    if (!w.comments?.length) delete w.comments;
  const onKept = comments.filter((c) => kept.includes(c.number));
  dropped.notTop6Comments = onKept.filter((c) => !key(c.user)).length;
  return {
    epics,
    items,
    ranked,
    activity,
    humans,
    commentsRead: comments.length,
    commentsKept: onKept.length - dropped.notTop6Comments,
    dropped,
  };
}
