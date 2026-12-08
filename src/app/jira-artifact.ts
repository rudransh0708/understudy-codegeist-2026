// The handover plan in Jira (D10, decided 8 Dec): the plan row's one Jira artifact.
//   epic (hierarchy ≥ 1)   → a child task "Handover: <item> → <backup>"
//   story/task (level 0)   → a sub-task with the same content
//   anything else          → a comment on the item (fallback)
// Idempotent by a label (or, for a comment, a marker line) derived from the plan's key, which is
// searched before writing, so a retry after a lost response never creates a second artifact.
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
  /** The key of an issue carrying this label, if one exists. */
  findByLabel(label: string): Promise<string | null>;
  createIssue(fields: Record<string, unknown>): Promise<string>;
  /** The id of a comment on the item whose text contains the marker, if one exists. */
  findComment(issueKey: string, marker: string): Promise<string | null>;
  addComment(issueKey: string, body: unknown): Promise<string>;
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

export interface PlanContent {
  planId: string;
  item: { key: string; title: string };
  backup: { accountId: string; name: string; consent: ConsentState | null };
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
        text(' while its owner is out. Drafted by Understudy, approved by a lead.'),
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
  const marker = `Understudy plan ${label}`;
  let kind: JiraArtifact['kind'] = null;
  try {
    const item = await port.item(c.item.key);
    const choice = chooseArtifact(item, await port.issueTypes(item.projectId));
    kind = choice.kind;
    const body = artifactBody(c, item.baseUrl, marker);
    if (choice.kind === 'comment') {
      const found = await port.findComment(item.key, marker);
      const commentId = found ?? (await port.addComment(item.key, body));
      return {
        state: 'created',
        kind,
        issueKey: item.key,
        commentId,
        error: null,
        at,
      };
    }
    const found = await port.findByLabel(label);
    const issueKey =
      found ??
      (await port.createIssue({
        project: { id: item.projectId },
        issuetype: { id: choice.issueTypeId },
        parent: { key: choice.parentKey },
        summary: `Handover: ${c.item.title} → ${c.backup.name}`.slice(0, 255),
        description: body,
        labels: ['understudy', label],
        ...(assignable(c.backup.consent) ? { assignee: { accountId: c.backup.accountId } } : {}),
      }));
    return {
      state: 'created',
      kind,
      issueKey,
      commentId: null,
      error: null,
      at,
    };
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
