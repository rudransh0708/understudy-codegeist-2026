// A plan's Jira item (Step 4): a link once written, or "Jira write failed · Retry". The retry
// writes the same plan again; the label search on the backend keeps it to one Jira item.
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import { Inline, Text } from '@atlaskit/primitives';
import { router } from '@forge/bridge';
import type { Plan } from '../../../src/app/contract';

const WHAT = { task: 'child task', subtask: 'sub-task', comment: 'comment' } as const;

export function JiraStatus({
  plan,
  onRetry,
  busy,
}: {
  plan: Plan;
  onRetry?: () => void;
  busy?: boolean;
}) {
  const j = plan.jira;
  if (!j) return <Text color="color.text.subtle">Not in Jira yet</Text>;
  if (j.state === 'created' && j.issueKey)
    return (
      // Relative URLs open without a prompt (router docs):
      // https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/router/
      <Button
        spacing="compact"
        appearance="subtle"
        onClick={() =>
          void router.open(
            j.kind === 'comment' && j.commentId
              ? `/browse/${j.issueKey}?focusedCommentId=${encodeURIComponent(j.commentId)}`
              : `/browse/${j.issueKey}`,
          )
        }
      >
        {j.kind === 'comment' ? `Comment on ${j.issueKey}` : `${j.issueKey}`} ·{' '}
        {j.kind ? WHAT[j.kind] : 'Jira'}
      </Button>
    );
  return (
    <Inline space="space.100" alignBlock="center">
      <Lozenge appearance="removed">Jira write failed</Lozenge>
      {onRetry && (
        <Button spacing="compact" isDisabled={busy} onClick={onRetry}>
          Retry
        </Button>
      )}
    </Inline>
  );
}
