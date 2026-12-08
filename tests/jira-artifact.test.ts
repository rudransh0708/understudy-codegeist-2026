import { describe, expect, it } from 'vitest';
import { adfToText } from '../src/adapters/adf';
import {
  artifactBody,
  assignable,
  chooseArtifact,
  planLabel,
  writeArtifact,
  type PlanContent,
} from '../src/app/jira-artifact';
import { MemoryJira, TYPES } from './helpers/memory-jira';

const item = (hierarchyLevel: number) => ({
  key: 'PAY-1',
  projectId: '10010',
  hierarchyLevel,
  subtask: hierarchyLevel < 0,
  baseUrl: 'https://example.atlassian.net',
});

const content: PlanContent = {
  planId: 'PAY-1|acc-sam|2026-12-15',
  item: { key: 'PAY-1', title: 'Billing retries' },
  backup: { accountId: 'acc-sam', name: 'Sam', consent: null },
  steps: ['Read the brief', 'Pair on the next retry change'],
  brief: { summary: 'Retries soft declines.', decisions: ['Cap at 4 attempts over 72 hours.'] },
};

describe('the plan’s Jira artifact (D10)', () => {
  it('picks a child task for an epic, a sub-task for a story or task, else a comment', () => {
    expect(chooseArtifact(item(1), TYPES)).toEqual({
      kind: 'task',
      issueTypeId: '10002',
      parentKey: 'PAY-1',
    });
    expect(chooseArtifact(item(0), TYPES)).toEqual({
      kind: 'subtask',
      issueTypeId: '10003',
      parentKey: 'PAY-1',
    });
    expect(chooseArtifact(item(-1), TYPES)).toEqual({ kind: 'comment', issueKey: 'PAY-1' });
    // A project without sub-tasks: a story falls back to a comment.
    expect(
      chooseArtifact(
        item(0),
        TYPES.filter((t) => !t.subtask),
      ).kind,
    ).toBe('comment');
  });

  it('derives one stable label per plan key, valid as a Jira label', () => {
    expect(planLabel(content.planId)).toBe(planLabel(content.planId));
    expect(planLabel(content.planId)).not.toBe(planLabel('PAY-1|acc-sam|2026-12-16'));
    expect(planLabel(content.planId)).toMatch(/^[a-z0-9-]+$/);
  });

  it('assigns only after a yes', () => {
    expect(
      [null, 'requested', 'declined', 'expired', 'pledged', 'trained'].map((c) =>
        assignable(c as never),
      ),
    ).toEqual([false, false, false, false, true, true]);
  });

  it('describes the steps, the brief and a link back to the item', () => {
    const t = adfToText(artifactBody(content, 'https://example.atlassian.net', 'MARK'));
    expect(t).toContain('Sam covers PAY-1 Billing retries');
    expect(t).toContain('Pair on the next retry change');
    expect(t).toContain('Cap at 4 attempts over 72 hours.');
    expect(t).toContain('MARK');
    expect(
      JSON.stringify(artifactBody(content, 'https://example.atlassian.net', 'MARK')),
    ).toContain('https://example.atlassian.net/browse/PAY-1');
  });

  it('falls back to one comment, found again by its marker instead of posted twice', async () => {
    const jira = new MemoryJira();
    jira.levels.set('PAY-1', -1);
    const now = new Date('2026-12-15T10:00:00Z');
    const first = await writeArtifact(jira, content, now);
    expect(first).toMatchObject({ state: 'created', kind: 'comment', issueKey: 'PAY-1' });
    const second = await writeArtifact(jira, content, now);
    expect(second.commentId).toBe(first.commentId);
    expect(jira.comments).toHaveLength(1);
    expect(jira.created).toHaveLength(0);
  });

  it('never throws: a refusal is a failed state with Jira’s reason', async () => {
    const jira = new MemoryJira();
    jira.down = 'Jira create issue: HTTP 403 You do not have permission';
    expect(await writeArtifact(jira, content, new Date())).toMatchObject({
      state: 'failed',
      issueKey: null,
      error: expect.stringMatching(/HTTP 403/),
    });
  });
});
