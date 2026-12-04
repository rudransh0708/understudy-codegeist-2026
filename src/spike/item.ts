// Pure helpers for reading one work item (summary, people, comments) from Jira REST and the
// Teamwork Graph. No @forge imports, so they are unit-tested and reused by the engine (Step 2+).

/** Jira user as returned inside REST issue fields. Email is never requested or kept. */
export interface JiraUser {
  accountId: string;
  displayName?: string;
  /** "atlassian" for people; "app" / "customer" otherwise. Bots are excluded from candidates. */
  accountType?: string;
}

export interface ItemComment {
  /** Jira comment id (numeric string), the id citations must use. */
  id: string;
  text: string;
  createdAt?: string;
  author?: { accountId?: string; name?: string };
  source: 'teamwork-graph' | 'rest';
}

export interface Candidate {
  accountId?: string;
  name: string;
  reasons: string[];
  /** Where each reason came from (D3: graph first, REST fallback counted). */
  sources: ('teamwork-graph' | 'rest')[];
}

export const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

/** Plain text from Atlassian Document Format (descriptions and REST comment bodies). */
export function adfToText(node: unknown): string {
  if (!node || typeof node !== 'object') return typeof node === 'string' ? node : '';
  const n = node as { type?: string; text?: string; content?: unknown[] };
  if (n.type === 'text') return n.text ?? '';
  const inner = (n.content ?? []).map(adfToText).join(n.type === 'doc' ? '\n' : '');
  return n.type === 'paragraph' || n.type === 'heading' || n.type === 'listItem'
    ? `${inner}\n`
    : inner;
}

/** Last path segment of a graph ARI: `…:issue-comment/<…>/10042` → `10042`. */
export const ariTail = (ari: string) => ari.slice(ari.lastIndexOf('/') + 1);

/** Accounts that are people. Unknown type counts as a person (graph authors carry no type). */
const isPerson = (u: JiraUser | undefined): u is JiraUser =>
  Boolean(u?.accountId) && (u?.accountType === undefined || u.accountType === 'atlassian');

/** One Teamwork Graph request as recorded in evidence (D3: every fallback has a reason). */
export interface GraphAttempt {
  query: string;
  ok: boolean;
  ms: number;
  rows?: number;
  error?: string;
}

/** Graph `User` fragment result → JiraUser. The id is an identity ARI ending in the account id. */
export function graphUser(u: unknown): JiraUser | undefined {
  const v = u as { id?: unknown; name?: unknown } | null | undefined;
  if (!v || typeof v.id !== 'string') return undefined;
  return { accountId: ariTail(v.id), ...(typeof v.name === 'string' && { displayName: v.name }) };
}

/** Finds one work item by key among `jiraSpaceWorkItems` edges and reads its people. */
export function workItemPeople(
  edges: unknown,
  issueKey: string,
): { found: boolean; assignee?: JiraUser; reporter?: JiraUser } {
  const list = Array.isArray(edges) ? (edges as { node?: Record<string, unknown> | null }[]) : [];
  const node = list.map((e) => e?.node).find((n) => n?.key === issueKey);
  if (!node) return { found: false };
  return { found: true, assignee: graphUser(node.assignee), reporter: graphUser(node.reporter) };
}

export interface People {
  assignee?: JiraUser;
  reporter?: JiraUser;
  source: 'teamwork-graph' | 'rest';
}

/**
 * Stub candidate list for S7: everyone with a direct link to the item, with the reason.
 * It proves the data path only; Step 3 replaces it with personalized PageRank.
 * It lists people with reasons and never scores them ("score work, never people").
 */
export function candidatesFrom(people: People, comments: readonly ItemComment[]): Candidate[] {
  const byKey = new Map<string, Candidate>();
  const add = (
    key: string,
    name: string,
    reason: string,
    source: Candidate['sources'][number],
    accountId?: string,
  ) => {
    const c = byKey.get(key) ?? {
      ...(accountId && { accountId }),
      name,
      reasons: [],
      sources: [],
    };
    if (!c.reasons.includes(reason)) c.reasons.push(reason);
    if (!c.sources.includes(source)) c.sources.push(source);
    byKey.set(key, c);
  };
  const { assignee, reporter, source } = people;
  if (isPerson(assignee))
    add(
      assignee.accountId,
      assignee.displayName ?? 'Unknown',
      'assignee',
      source,
      assignee.accountId,
    );
  if (isPerson(reporter))
    add(
      reporter.accountId,
      reporter.displayName ?? 'Unknown',
      'reporter',
      source,
      reporter.accountId,
    );
  const counts = new Map<string, number>();
  for (const c of comments) {
    const key = c.author?.accountId ?? c.author?.name;
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const c of comments) {
    const key = c.author?.accountId ?? c.author?.name;
    if (!key) continue;
    add(
      key,
      c.author?.name ?? 'Unknown',
      `commented ×${counts.get(key) ?? 1}`,
      c.source,
      c.author?.accountId,
    );
  }
  return [...byKey.values()];
}
