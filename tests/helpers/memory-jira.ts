// An in-memory Jira for the plan's artifact: issue types per level, labels, comments, and
// switchable failures (the whole write, or only the response after Jira created the issue).
import { adfToText } from '../../src/adapters/adf';
import type { JiraIssueType, JiraPort } from '../../src/app/jira-artifact';

export const TYPES: JiraIssueType[] = [
  { id: '10000', name: 'Epic', subtask: false, hierarchyLevel: 1 },
  { id: '10001', name: 'Story', subtask: false, hierarchyLevel: 0 },
  { id: '10002', name: 'Task', subtask: false, hierarchyLevel: 0 },
  { id: '10003', name: 'Subtask', subtask: true, hierarchyLevel: -1 },
];

export class MemoryJira implements JiraPort {
  /** Hierarchy level per item key; unlisted keys are epics. */
  levels = new Map<string, number>();
  types: JiraIssueType[] = TYPES;
  created: { key: string; fields: Record<string, unknown>; done?: boolean }[] = [];
  comments: { id: string; issueKey: string; body: unknown }[] = [];
  /** Throw on every call while set. */
  down: string | null = null;
  /** Create the issue, then lose the response once (a timeout after Jira wrote it). */
  loseResponseOnce = false;
  private n = 100;

  private check() {
    if (this.down) throw new Error(this.down);
  }
  async item(key: string) {
    this.check();
    const level = this.levels.get(key) ?? 1;
    return {
      key,
      projectId: '10010',
      hierarchyLevel: level,
      subtask: level < 0,
      baseUrl: 'https://example.atlassian.net',
    };
  }
  async issueTypes() {
    this.check();
    return this.types;
  }
  async findByLabel(label: string, openOnly: boolean) {
    this.check();
    return (
      [...this.created]
        .reverse()
        .find((c) => (c.fields.labels as string[]).includes(label) && !(openOnly && c.done))?.key ??
      null
    );
  }
  /** Issues outside `created` (from before the handover label) by key: open unless listed. */
  doneKeys = new Set<string>();
  /** Labels typed by people on issues outside `created` (key → labels). */
  typedLabels: Record<string, string[]> = {};
  async labelledInProject() {
    this.check();
    const out: Record<string, string[]> = {};
    for (const [k, l] of Object.entries(this.typedLabels)) if (l.includes('understudy')) out[k] = l;
    for (const c of this.created) {
      const labels = c.fields.labels as string[];
      if (labels.includes('understudy')) out[c.key] = labels;
    }
    return out;
  }
  async isOpen(key: string) {
    this.check();
    const c = this.created.find((x) => x.key === key);
    return c ? !c.done : !this.doneKeys.has(key) && /^PAY-\d+$/.test(key);
  }
  async createIssue(fields: Record<string, unknown>) {
    this.check();
    const key = `PAY-${this.n++}`;
    this.created.push({ key, fields });
    if (this.loseResponseOnce) {
      this.loseResponseOnce = false;
      throw new Error('Jira create issue: socket hang up');
    }
    return key;
  }
  async findComment(issueKey: string, marker: string) {
    this.check();
    return (
      this.comments.find((c) => c.issueKey === issueKey && adfToText(c.body).includes(marker))
        ?.id ?? null
    );
  }
  async addComment(issueKey: string, body: unknown) {
    this.check();
    const id = String(this.n++);
    this.comments.push({ id, issueKey, body });
    return id;
  }
}
