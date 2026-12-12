// Which Jira items and comments Understudy wrote in a project (own-work.ts): a stored plan
// record names it AND Jira carries the plan's (item, backup) handover label on it. A label alone
// is not enough (anyone can type one); a record alone is not either (the issue may have been
// reused for other work and relabelled). Comments are checked by their marker in the scan.
import type { OwnArtifacts } from '../scan/own-work';
import type { Plan } from './handover';
import { handoverLabel, type JiraPort } from './jira-artifact';

export async function ownArtifacts(
  plans: readonly Plan[],
  jira: Pick<JiraPort, 'labelledInProject'>,
  projectId: string,
): Promise<OwnArtifacts> {
  const made = plans.filter((p) => p.jira?.state === 'created' && p.jira.issueKey);
  const tasks = made.filter((p) => p.jira?.kind === 'task' || p.jira?.kind === 'subtask');
  const commentIds = made
    .filter((p) => p.jira?.kind === 'comment' && p.jira.commentId)
    .map((p) => p.jira?.commentId as string);
  if (!tasks.length) return { issueKeys: [], commentIds };
  const labelled = await jira.labelledInProject(projectId);
  const issueKeys = tasks
    .filter((p) =>
      (labelled[p.jira?.issueKey ?? ''] ?? []).includes(
        handoverLabel(p.issueKey, p.backupAccountId),
      ),
    )
    .map((p) => p.jira?.issueKey as string);
  return { issueKeys: [...new Set(issueKeys)], commentIds };
}
