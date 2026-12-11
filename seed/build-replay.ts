// Layer 3 of the fresh-site test (docs/fresh-site.md): builds seed/replay.yaml, the STRUCTURE of
// ~60 days of a public GitHub repo's issues and pull requests, replayed as project RW.
//
//   npm run replay:build -- <owner/repo> <from YYYY-MM-DD> <to YYYY-MM-DD>
//
// Taken: who opened each issue or pull request, who was assigned, who wrote the fix, who
// commented, open or closed, and creation order. NOT taken: any title, body or comment text
// (items get neutral titles, comments a neutral line), any username (contributors become the
// 6 seed accounts by activity rank: rank 1 → env 1, …). Bots are dropped. People outside the
// top 6 are dropped too: an item they opened is credited to its first top-6 participant, or
// left out when there is none. Labels are counted, not replayed (a label is never a knowledge
// signal, R8). An issue fixed by a pull request ("fixes #12" in the PR) becomes an epic with
// the pull request as its child, so "who wrote the fix" is a real edge.
//
// Public, unauthenticated GitHub REST (60 requests an hour; this needs about 4). Nothing about
// the user or the project is sent.
import { writeFileSync } from 'node:fs';
import { stringify } from 'yaml';

const [repo = '', from = '', to = ''] = process.argv.slice(2);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !DAY.test(from) || !DAY.test(to))
  throw new Error('usage: npm run replay:build -- <owner/repo> <from YYYY-MM-DD> <to YYYY-MM-DD>');

interface User {
  login: string;
  type: string;
}
interface Issue {
  number: number;
  user: User;
  assignees: User[];
  state: 'open' | 'closed';
  created_at: string;
  labels: { name: string }[];
  body: string | null;
  pull_request?: { merged_at: string | null };
}
interface IssueComment {
  issue_url: string;
  user: User;
  created_at: string;
}

const API = `https://api.github.com/repos/${repo}`;
async function all<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= 10; page++) {
    // GET /repos/{owner}/{repo}/issues and /issues/comments (public REST, no token)
    const res = await fetch(`${API}${path}&per_page=100&page=${page}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'understudy-replay' },
    });
    if (!res.ok) throw new Error(`GitHub ${res.status} on ${path}`);
    const rows = (await res.json()) as T[];
    out.push(...rows);
    if (rows.length < 100) break;
  }
  return out;
}

const isBot = (u: User) => u.type === 'Bot' || u.login.endsWith('[bot]');
const inWindow = (t: string) => t.slice(0, 10) >= from && t.slice(0, 10) <= to;

async function main() {
  const issues = (await all<Issue>(`/issues?state=all&since=${from}T00:00:00Z`))
    .filter((i) => inWindow(i.created_at))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.number - b.number);
  const numbers = new Set(issues.map((i) => i.number));
  const comments = (await all<IssueComment>(`/issues/comments?since=${from}T00:00:00Z`))
    .filter((c) => c.created_at.slice(0, 10) <= to)
    .map((c) => ({ ...c, number: Number(c.issue_url.split('/').pop()) }))
    .filter((c) => numbers.has(c.number) && !isBot(c.user))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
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
  // The 6 seed accounts in env order (seed/northwind.yaml): rank 1 → env 1.
  const KEYS = ['priya', 'sam', 'ali', 'mei', 'omar', 'lena'];
  const keyOf = new Map(ranked.slice(0, 6).map((login, i) => [login, KEYS[i] as string]));
  const key = (u: User | undefined) => (u ? keyOf.get(u.login) : undefined);

  // "fixes #12": which pull request fixed which issue (only numbers are read from the body).
  const FIX = /\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\s+#(\d+)/gi;
  const fixedBy = new Map<number, Issue>();
  for (const pr of humans.filter((i) => i.pull_request))
    for (const m of (pr.body ?? '').matchAll(FIX)) {
      const n = Number(m[1]);
      const target = humans.find((i) => i.number === n && !i.pull_request);
      if (target && !fixedBy.has(n) && key(pr.user)) fixedBy.set(n, pr);
    }
  const fixes = new Set([...fixedBy.values()].map((pr) => pr.number));

  const commentsOn = (n: number) =>
    comments
      .filter((c) => c.number === n && key(c.user))
      .map((c, i) => ({ author: key(c.user) as string, text: `Comment ${i + 1}.` }));
  const creatorOf = (i: Issue) => key(i.user) ?? commentsOn(i.number)[0]?.author;

  let n = 0;
  const label = () => String(++n).padStart(2, '0');
  const epics: unknown[] = [];
  const items: unknown[] = [];
  const dropped = { bots: issues.length - humans.length, noTop6: 0 };
  for (const i of humans) {
    if (fixes.has(i.number)) continue; // replayed as the child of the issue it fixed
    const creator = creatorOf(i);
    if (!creator) {
      dropped.noTop6++;
      continue;
    }
    const status = i.state === 'closed' ? 'done' : 'todo';
    const pr = fixedBy.get(i.number);
    const assigned = i.assignees.map(key).find(Boolean);
    if (pr) {
      const id = `rw-${label()}`;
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
      const id = `rw-${label()}`;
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

  const labels = new Map<string, number>();
  humans.forEach((i) => i.labels.forEach((l) => labels.set(l.name, (labels.get(l.name) ?? 0) + 1)));
  const spec = {
    version: 1,
    groundTruth: false,
    seedLabel: 'understudy-seed',
    idLabelPrefix: 'rw-',
    people: KEYS.map((k, i) => ({
      key: k,
      env: i + 1,
      name: k,
      role: `Activity rank ${i + 1}`,
      team: 'replay',
    })),
    teams: [{ key: 'replay', name: 'Real-world replay', spaces: ['RW'] }],
    spaces: { jira: [{ key: 'RW', name: 'Real-world replay', team: 'replay' }], confluence: [] },
    // Not created on the site: the replay has no goal (the spec type needs one).
    goal: {
      id: 'none',
      name: 'None',
      owner: 'priya',
      target: to,
      linkedEpics: [],
      update: { author: 'priya', status: 'none', text: 'None.' },
    },
    settings: {
      overloadCap: 15,
      criticalDueDays: 14,
      importanceWeights: { base: 1, goalLinked: 1, dueSoon: 1 },
    },
    rules: [],
    busFactors: [],
    absences: [],
    decisions: [],
    epics,
    items,
    pages: [],
  };
  const header = [
    '# Layer 3 replay (docs/fresh-site.md). GENERATED by seed/build-replay.ts: do not edit.',
    `# Source: ${repo}, issues and pull requests created ${from}..${to}, fetched ${new Date().toISOString().slice(0, 10)}.`,
    '# Structure only: no original titles, text or usernames. People = activity rank (1 = most active).',
    `# ${humans.length} human items (${dropped.bots} bot items dropped, ${dropped.noTop6} with no top-6 participant dropped);`,
    `# ${epics.length} fixed issues replayed as epics with their fix as a child; ${comments.length} human comments read,`,
    `# ${[...epics, ...items].reduce((s: number, w) => s + ((w as { comments?: unknown[] }).comments ?? []).length, 0)} kept (top-6 authors).`,
    `# Activity of ranks 1-6: ${ranked
      .slice(0, 6)
      .map((l) => activity.get(l))
      .join(', ')} (of ${ranked.length} people).`,
    `# Labels read, not replayed: ${labels.size} distinct, on ${humans.filter((i) => i.labels.length).length} items.`,
    '',
  ].join('\n');
  writeFileSync(
    new URL('./replay.yaml', import.meta.url),
    header + stringify(spec, { lineWidth: 100 }),
  );
  console.log(header);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
