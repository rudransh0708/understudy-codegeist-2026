// The handover plan in Jira (D10, decided 8 Dec): the plan row's one Jira artifact.
//   epic (hierarchy ≥ 1)   → a child task "Handover: <item> → <backup>"
//   story/task (level 0)   → a sub-task with the same content
//   anything else          → a comment on the item (fallback)
// One open Jira handover per (item, backup), across days: before creating, it looks for
//   1. this plan's own label (any status): a retry after a lost response,
//   2. an open issue with the (item, backup) handover label, or an earlier plan's recorded
//      Jira key that is still open: a new day's plan for the same handover reuses it.
// Only then does it create. The date stays in the SQL plan history (D5), not in Jira.
// Pure except for the JiraPort, which the app wires to Jira REST as the user (write:jira-work).
import { createHash } from 'node:crypto';
import type { ConsentState } from '../engine/pick';

export interface JiraArtifact {
  state: 'created' | 'failed';
  kind: 'task' | 'subtask' | 'comment' | null;
  /** The created (or found) issue; for a comment, the item it is on. */
  issueKey: string | null;
  commentId: string | null;
  error: string | null;
  at: string;
  /** True when an open handover from an earlier plan (another day) was linked, not created. */
  reused?: boolean;
}

export interface JiraItemInfo {
  key: string;
  projectId: string;
  hierarchyLevel: number;
  subtask: boolean;
  /** The site's base URL, for links in the description. */
  baseUrl: string;
}

export interface JiraIssueType {
  id: string;
  name: string;
  subtask: boolean;
  hierarchyLevel: number;
}

/** Jira REST, as the user. Every call may throw; the caller records the failure. */
export interface JiraPort {
  item(issueKey: string): Promise<JiraItemInfo>;
  issueTypes(projectId: string): Promise<JiraIssueType[]>;
  /** The newest issue carrying this label, if any; only unresolved ones when openOnly. */
  findByLabel(label: string, openOnly: boolean): Promise<string | null>;
  /** Whether the issue exists and is not done (false for a deleted issue). */
  isOpen(issueKey: string): Promise<boolean>;
  createIssue(fields: Record<string, unknown>): Promise<string>;
  /** The id of a comment on the item whose text contains the marker, if one exists. */
  findComment(issueKey: string, marker: string): Promise<string | null>;
  addComment(issueKey: string, body: unknown): Promise<string>;
  /** Issues in the project carrying the `understudy` label, with all their labels (≤ 100). */
  labelledInProject(projectId: string): Promise<Record<string, string[]>>;
}

export type ArtifactChoice =
  | { kind: 'task' | 'subtask'; issueTypeId: string; parentKey: string }
  | { kind: 'comment'; issueKey: string };

/** What to write for this item, from its level and the project's creatable types. */
export function chooseArtifact(
  item: JiraItemInfo,
  types: readonly JiraIssueType[],
): ArtifactChoice {
  if (item.hierarchyLevel >= 1) {
    const standard = types.filter((t) => !t.subtask && t.hierarchyLevel === 0);
    const task = standard.find((t) => t.name.toLowerCase() === 'task') ?? standard[0];
    if (task) return { kind: 'task', issueTypeId: task.id, parentKey: item.key };
  } else if (item.hierarchyLevel === 0 && !item.subtask) {
    const sub = types.find((t) => t.subtask);
    if (sub) return { kind: 'subtask', issueTypeId: sub.id, parentKey: item.key };
  }
  return { kind: 'comment', issueKey: item.key };
}

/** A Jira label (no spaces) unique to the plan key "<issueKey>|<backup>|<date>". */
export const planLabel = (planId: string) =>
  `understudy-plan-${createHash('sha256').update(planId).digest('hex').slice(0, 12)}`;

/** One label per (item, backup): every day's plan for the same handover shares it. */
export const handoverLabel = (issueKey: string, backupAccountId: string) =>
  `understudy-handover-${issueKey.toLowerCase()}-${createHash('sha256').update(backupAccountId).digest('hex').slice(0, 8)}`;

export interface PlanContent {
  planId: string;
  /** Jira keys recorded on earlier plans for the same item and backup, newest first. */
  earlierKeys?: string[];
  item: { key: string; title: string };
  backup: { accountId: string; name: string; consent: ConsentState | null; newToWork?: boolean };
  steps: string[];
  brief: { summary: string; decisions: string[] } | null;
}

/** The backup is assigned only once they have said yes (pledged or trained, D10). */
export const assignable = (c: ConsentState | null) => c === 'pledged' || c === 'trained';

const text = (t: string, href?: string) =>
  href
    ? { type: 'text', text: t, marks: [{ type: 'link', attrs: { href } }] }
    : { type: 'text', text: t };
const para = (...content: unknown[]) => ({ type: 'paragraph', content });
const bullets = (items: string[]) => ({
  type: 'bulletList',
  content: items.map((s) => ({ type: 'listItem', content: [para(text(s))] })),
});
const heading = (t: string) => ({ type: 'heading', attrs: { level: 3 }, content: [text(t)] });

/** The description (or comment) body: steps, the brief, and where to open it. ADF. */
export function artifactBody(c: PlanContent, baseUrl: string, marker: string) {
  const itemUrl = `${baseUrl}/browse/${c.item.key}`;
  return {
    type: 'doc',
    version: 1,
    content: [
      para(
        text(`${c.backup.name} covers `),
        text(`${c.item.key} ${c.item.title}`, itemUrl),
        text(
          `${c.backup.newToWork ? ' (new to this work: the plan starts with orientation)' : ''} while its owner is out. Drafted by Understudy, approved by a lead.`,
        ),
      ),
      heading('Learn-by-doing steps'),
      bullets(c.steps.length ? c.steps : ['Read the brief and pair on the next change.']),
      ...(c.brief
        ? [
            heading('Brief'),
            para(text(c.brief.summary)),
            ...(c.brief.decisions.length
              ? [heading('Decisions & why'), bullets(c.brief.decisions)]
              : []),
          ]
        : []),
      para(
        text('Full brief with citations: open Understudy on '),
        text(c.item.key, itemUrl),
        text('.'),
      ),
      para(text(marker)),
    ],
  };
}

/**
 * Writes the plan's one artifact, or finds the one an earlier attempt wrote (its response lost).
 * Never throws: a failure is a recorded state.
 */
export async function writeArtifact(
  port: JiraPort,
  c: PlanContent,
  now: Date,
): Promise<JiraArtifact> {
  const at = now.toISOString();
  const label = planLabel(c.planId);
  const shared = handoverLabel(c.item.key, c.backup.accountId);
  // Comments have no status: one per (item, backup), found by this marker on any day.
  const marker = `Understudy handover ${shared}`;
  let kind: JiraArtifact['kind'] = null;
  const done = (issueKey: string, commentId: string | null, reused: boolean): JiraArtifact => ({
    state: 'created',
    kind,
    issueKey,
    commentId,
    error: null,
    at,
    ...(reused && { reused }),
  });
  try {
    const item = await port.item(c.item.key);
    const choice = chooseArtifact(item, await port.issueTypes(item.projectId));
    kind = choice.kind;
    const body = artifactBody(c, item.baseUrl, marker);
    if (choice.kind === 'comment') {
      const found = await port.findComment(item.key, marker);
      return done(item.key, found ?? (await port.addComment(item.key, body)), Boolean(found));
    }
    const mine = await port.findByLabel(label, false);
    if (mine) return done(mine, null, false);
    const open = await port.findByLabel(shared, true);
    if (open) return done(open, null, true);
    for (const key of c.earlierKeys ?? []) if (await port.isOpen(key)) return done(key, null, true);
    const issueKey = await port.createIssue({
      project: { id: item.projectId },
      issuetype: { id: choice.issueTypeId },
      parent: { key: choice.parentKey },
      summary: `Handover: ${c.item.title} → ${c.backup.name}`.slice(0, 255),
      description: body,
      labels: ['understudy', shared, label],
      ...(assignable(c.backup.consent) ? { assignee: { accountId: c.backup.accountId } } : {}),
    });
    return done(issueKey, null, false);
  } catch (err) {
    return {
      state: 'failed',
      kind,
      issueKey: null,
      commentId: null,
      error: err instanceof Error ? err.message : String(err),
      at,
    };
  }
}
